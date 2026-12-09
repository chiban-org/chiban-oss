import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const PACK_DIR = fileURLToPath(new URL('.', import.meta.url))
const TEST_OR_FIXTURE = /\.(test\.tsx?|fixtures\.ts)$/
const ANY_TEXT = /^/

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

async function typeScriptModules(dir: string): Promise<string[]> {
  const files = await filesMatching([dir], ANY_TEXT)
  return files.map((file) => path.relative(dir, file).split(path.sep).join('/')).sort()
}

describe('me pack data', () => {
  it('keeps no pack data in TypeScript', async () =>
    expect((await typeScriptModules(PACK_DIR)).filter((f) => !TEST_OR_FIXTURE.test(f))).toEqual(
      ME_KEPT,
    ))
})
