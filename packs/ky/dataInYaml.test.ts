import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const TYPESCRIPT_MODULE = /\.tsx?$/
const TEST_OR_FIXTURE = /\.(test\.tsx?|fixtures\.ts)$/

const KY_KEPT = [
  'abutters/administrativeOfficial.ts',
  'abutters/resolver.ts',
  'abutters/resolverRoles.ts',
  'abutters/strategy.ts',
  'code.ts',
  'generated/source.d.json.ts',
  'holidays.ts',
  'index.ts',
  'scenarios/boardCases.ts',
  'scenarios/index.ts',
  'scenarios/mapAmendmentCases.ts',
  'scenarios/runOutCases.ts',
  'source.ts',
]

function typeScriptModules(root: string): string[] {
  const dir = path.resolve(__dirname, '../..', root)
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => TYPESCRIPT_MODULE.test(file))
    .map((file) => file.split(path.sep).join('/'))
    .sort()
}

describe('ky pack data', () => {
  it('keeps no pack data in TypeScript', () =>
    expect(typeScriptModules('packs/ky').filter((f) => !TEST_OR_FIXTURE.test(f))).toEqual(KY_KEPT))
})
