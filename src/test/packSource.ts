import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { StatePack } from '@/features/packs/schema'
import type { PackCode } from '@/features/packs/source/packCode'
import { sourceOf, withoutUndefined } from '@/features/packs/source/sourceOf'
import { ruleRef } from '@/features/packs/source/statePackFrom'
import { defaultLayout } from '../../scripts/packs/layout'
import { emitPackFiles, type PackLayout } from '../../scripts/packs/yaml/emitPack'
import { readYamlText } from '../../scripts/packs/yaml/readYaml'
import { packInvalid } from '../../scripts/packs/yaml/sourceIssues'

const ROOT = path.resolve(__dirname, '../..')
const IMPORT_STATEMENT = /^import\b[^'"]*['"]([^'"]+)['"]/gm
const TYPE_ONLY = /^import type\b/

export function valueImports(file: string): string[] {
  const source = readFileSync(path.resolve(ROOT, file), 'utf8')
  return [...source.matchAll(IMPORT_STATEMENT)]
    .filter((match) => !TYPE_ONLY.test(match[0]))
    .map((match) => match[1] ?? '')
}

export function dataOf(pack: StatePack): Record<string, unknown> {
  const {
    holidays: _holidays,
    defaultLicenseType: _defaultLicenseType,
    ruleTransitions,
    ruleAreas,
    ...rest
  } = pack
  return withoutUndefined({
    ...rest,
    ruleTransitions: ruleTransitions.map(({ remediation: _remediation, ...t }) => t),
    ruleAreas: ruleAreas.map((area) => ({ title: area.title, rules: area.rules.map(ruleRef) })),
  })
}

type Remediation = NonNullable<RuleTransition['remediation']>

export function codeFor(pack: StatePack): PackCode {
  const remediations = [
    ...new Set(
      pack.ruleTransitions.flatMap((t) => (t.remediation === undefined ? [] : [t.remediation])),
    ),
  ]
  return {
    holidays: { 'xx.holidays': pack.holidays },
    remediations: Object.fromEntries(
      remediations.map((fn, i): [string, Remediation] => [`xx.remediation_${i + 1}`, fn]),
    ),
  }
}

function codeText(code: PackCode): string {
  const keys = (table: object, stub: string) =>
    Object.keys(table)
      .map((key) => `'${key}': ${stub}`)
      .join(', ')
  return `export const PACK_CODE = {\n  holidays: { ${keys(code.holidays, '() => []')} },\n  remediations: { ${keys(code.remediations, '() => []')} },\n}\n`
}

export function emitToTemp(
  pack: StatePack,
  layout: PackLayout = defaultLayout(pack),
): Record<string, string> {
  const code = codeFor(pack)
  return {
    ...Object.fromEntries(emitPackFiles(sourceOf(pack, code, {}), layout)),
    'code.ts': codeText(code),
  }
}

export function packYamlFiles(root: string, part: string): string[] {
  const file = path.join(root, 'pack.yaml')
  const read = readYamlText(file, readFileSync(path.resolve(ROOT, file), 'utf8'))
  if (!read.ok) throw packInvalid(read.issues)
  const value = read.value as { files?: object } | null
  const files = new Map(Object.entries(value?.files ?? {}))
  const listed: unknown = files.get(part)
  if (typeof listed === 'string') return [listed]
  return Array.isArray(listed) ? listed.map(String) : []
}
