import { AppError, ErrorIds } from '@/constants/errorIds'
import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { PackManifest, PackRule } from '@/features/packs/schema/manifest'
import type { StatePack } from '@/features/packs/schema/statePack'
import type { PackCode } from './packCode'
import type { PackSourceInput } from './sourceSchema'

export interface SourceIssue {
  path: (string | number)[]
  message: string
}

export function ruleRef(rule: Pick<PackRule, 'key' | 'version'>): string {
  return `${rule.key}@${rule.version}`
}

function rulesByRef(source: PackSourceInput): Map<string, PackRule> {
  const rules = (source.manifest as PackManifest).rules
  return new Map(rules.map((rule) => [ruleRef(rule), rule]))
}

function codeKeyIssue(
  table: Readonly<Record<string, unknown>>,
  key: string,
  missing: string,
): string | null {
  if (!Object.hasOwn(table, key)) return `${missing} ${key}`
  const found: unknown = new Map(Object.entries(table)).get(key)
  return typeof found === 'function' ? null : `${key} is not a function`
}

export function sourceReferenceIssues(source: PackSourceInput, code: PackCode): SourceIssue[] {
  const issues: SourceIssue[] = []
  const holidays = codeKeyIssue(code.holidays, source.holidays, 'no holidays function')
  if (holidays !== null) issues.push({ path: ['holidays'], message: holidays })
  source.ruleTransitions.forEach((t, i) => {
    const issue =
      t.remediation === undefined
        ? null
        : codeKeyIssue(code.remediations, t.remediation, 'no remediation')
    if (issue !== null) issues.push({ path: ['ruleTransitions', i, 'remediation'], message: issue })
  })
  const abutterParams = new Set((source.manifest as PackManifest).abutterParams.map((p) => p.key))
  for (const key of code.abutterParams ?? []) {
    if (!abutterParams.has(key)) {
      issues.push({ path: ['manifest', 'abutterParams'], message: `no abutter params ${key}` })
    }
  }
  const rules = rulesByRef(source)
  source.ruleAreas.forEach((area, i) => {
    area.rules.forEach((ref, j) => {
      if (!rules.has(ref))
        issues.push({ path: ['ruleAreas', i, 'rules', j], message: `no rule ${ref}` })
    })
  })
  return issues
}

function unresolved(key: string): AppError {
  return new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', { key })
}

function resolved<T>(table: Readonly<Record<string, T>>, key: string): T {
  const found = new Map(Object.entries(table)).get(key)
  if (found === undefined) throw unresolved(key)
  return found
}

function resolvedRule(rules: ReadonlyMap<string, PackRule>, ref: string): PackRule {
  const found = rules.get(ref)
  if (found === undefined) throw unresolved(ref)
  return found
}

export function statePackFrom(source: PackSourceInput, code: PackCode): StatePack {
  const issues = sourceReferenceIssues(source, code)
  if (issues.length > 0) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', {
      issues: issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    })
  }
  const {
    classificationKeys,
    defaultLicenseTypes,
    holidays,
    ruleAreas,
    ruleTransitions,
    starters,
    ...rest
  } = source
  const manifest = source.manifest as PackManifest
  const rules = rulesByRef(source)
  const licenses = new Map(Object.entries(defaultLicenseTypes))
  return {
    ...rest,
    manifest,
    starters: starters as readonly unknown[] as StatePack['starters'],
    classificationKeys: classificationKeys ?? manifest.classifications.map((c) => c.key),
    holidays: resolved(code.holidays, holidays),
    defaultLicenseType: (key) => licenses.get(key) ?? null,
    ruleTransitions: ruleTransitions.map(
      ({ remediation, ...t }): RuleTransition =>
        remediation === undefined
          ? (t as RuleTransition)
          : { ...(t as RuleTransition), remediation: resolved(code.remediations, remediation) },
    ),
    ruleAreas: ruleAreas.map((area) => ({
      title: area.title,
      rules: area.rules.map((ref) => resolvedRule(rules, ref)),
    })),
  }
}
