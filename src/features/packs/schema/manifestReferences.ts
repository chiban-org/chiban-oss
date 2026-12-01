import { ENGINE_RECIPIENT_ROLES } from '@/features/abutters/roles'
import { UNIQUE_BOARD_FUNCTIONS } from './boardTypes'
import { clockFactConditions } from './clockFacts'
import type { PackManifestData } from './manifest'

const engineRecipientRoles: readonly string[] = ENGINE_RECIPIENT_ROLES

function duplicateKeys(label: string, keys: readonly string[]): string[] {
  const seen = new Set<string>()
  const issues: string[] = []
  for (const key of keys) {
    if (seen.has(key)) issues.push(`duplicate ${label} ${key}`)
    seen.add(key)
  }
  return issues
}

function uniqueFunctionIssues(m: PackManifestData): string[] {
  return UNIQUE_BOARD_FUNCTIONS.flatMap((fn) => {
    const [first, ...rest] = m.boardTypes.filter((b) => b.function === fn)
    return first === undefined
      ? []
      : rest.map((b) => `board types ${first.key} and ${b.key} share the unique function ${fn}`)
  })
}

function determinationReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  const regional = m.roles.determinations.regionalImpact
  const role =
    regional !== null && !declared.has(regional)
      ? [`role determinations.regionalImpact names unknown determination ${regional}`]
      : []
  const proximity = m.rules.flatMap((r) =>
    r.kind === 'proximity' && !declared.has(r.determinationKey)
      ? [
          `proximity ${r.key} names determination ${r.determinationKey}, which the pack does not declare`,
        ]
      : [],
  )
  return [...role, ...proximity]
}

const REGIONAL_IMPACT_WORKFLOW_ANSWERS = [
  { key: 'yes', satisfies: true, requires: null },
  { key: 'no', satisfies: false, requires: null },
  { key: 'previously_determined', satisfies: false, requires: 'reference' },
] as const

export function regionalImpactWorkflowIssues(m: PackManifestData): string[] {
  const key = m.roles.determinations.regionalImpact
  const determination = m.determinations.find((d) => d.key === key)
  if (determination === undefined) return []
  const matches =
    determination.answers.length === REGIONAL_IMPACT_WORKFLOW_ANSWERS.length &&
    REGIONAL_IMPACT_WORKFLOW_ANSWERS.every((wanted) =>
      determination.answers.some(
        (a) =>
          a.key === wanted.key &&
          a.satisfies === wanted.satisfies &&
          a.requires === wanted.requires,
      ),
    )
  return matches
    ? []
    : [
        `the regional impact workflow needs answers yes, no and previously_determined on ${determination.key}`,
      ]
}

export function conditionReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  const notices = m.rules.flatMap((r) =>
    r.kind === 'notice_requirement' && r.onlyWhen !== undefined && !declared.has(r.onlyWhen)
      ? [`notice_requirement ${r.key} onlyWhen ${r.onlyWhen} is not a declared determination`]
      : [],
  )
  const roles = m.classifications.flatMap((c) =>
    (c.abutters?.conditionalRoles ?? []).flatMap((conditional) =>
      declared.has(conditional.when)
        ? []
        : [
            `classification ${c.key} conditional role ${conditional.role} waits on ${conditional.when}, which is not a declared determination`,
          ],
    ),
  )
  return [...notices, ...roles]
}

export function determinationFactIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  return m.rules.flatMap((r) =>
    r.kind !== 'clock'
      ? []
      : clockFactConditions(r).flatMap((c) =>
          c.fact === 'determination' && !declared.has(c.key)
            ? [`clock ${r.key} names determination ${c.key}, which the pack does not declare`]
            : [],
        ),
  )
}

function agencyIssues(m: PackManifestData): string[] {
  return m.agencyRecipients
    .filter((a) => engineRecipientRoles.includes(a.key))
    .map((a) => `agency recipient ${a.key} reuses an engine recipient role`)
}

export function contractReferenceIssues(m: PackManifestData): string[] {
  return [
    ...duplicateKeys(
      'determination',
      m.determinations.map((d) => d.key),
    ),
    ...duplicateKeys(
      'agency recipient',
      m.agencyRecipients.map((a) => a.key),
    ),
    ...duplicateKeys(
      'board type',
      m.boardTypes.map((b) => b.key),
    ),
    ...uniqueFunctionIssues(m),
    ...determinationReferenceIssues(m),
    ...regionalImpactWorkflowIssues(m),
    ...conditionReferenceIssues(m),
    ...determinationFactIssues(m),
    ...agencyIssues(m),
  ]
}
