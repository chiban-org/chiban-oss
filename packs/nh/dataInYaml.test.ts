import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const TEST_OR_FIXTURE = /\.(?:test\.tsx?|fixtures\.ts)$/

function typeScriptModules(folder: string): string[] {
  const base = path.join(ROOT, folder)
  return readdirSync(base, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => file.split(path.sep).join('/'))
    .sort()
}

const NH_KEPT = [
  'abutters/resolver.ts',
  'abutters/resolverContext.ts',
  'abutters/resolverParcels.ts',
  'abutters/resolverRoles.ts',
  'abutters/resolverSources.ts',
  'abutters/strategy.ts',
  'code.ts',
  'generated/source.d.json.ts',
  'holidays.ts',
  'index.ts',
  'scenarios/boardCases.ts',
  'scenarios/index.ts',
  'scenarios/runOutCases.ts',
  'source.ts',
]

describe('the NH pack folder', () => {
  it('keeps no pack data in TypeScript', () =>
    expect(typeScriptModules('packs/nh').filter((f) => !TEST_OR_FIXTURE.test(f))).toEqual(NH_KEPT))
})
