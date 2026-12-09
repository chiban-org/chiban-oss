import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { typeScriptModules } from '@/test/sourceScan'

const PACK_DIR = fileURLToPath(new URL('.', import.meta.url))

const ME_KEPT = [
  'abutters/resolver.ts',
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

describe('me pack data', () => {
  it('keeps no pack data in TypeScript', async () =>
    expect(await typeScriptModules(PACK_DIR)).toEqual(ME_KEPT))
})
