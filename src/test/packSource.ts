import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { StatePack } from '@/features/packs/schema'
import { withoutUndefined } from '@/features/packs/source/sourceOf'
import { ruleRef } from '@/features/packs/source/statePackFrom'

const ROOT = path.resolve(__dirname, '../..')
const IMPORT_STATEMENT = /^import\b[^'"]*['"]([^'"]+)['"]/gm
const TYPE_ONLY = /^import type\b/

export function valueImports(file: string): string[] {
  const source = readFileSync(path.join(ROOT, file), 'utf8')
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
