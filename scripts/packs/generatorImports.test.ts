import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const RUNTIME = [/^src\/features\/packs\/registry\.ts$/, /^packs\/[^/]+\/generated\/source\.json$/]

async function inputsOf(entry: string): Promise<string[]> {
  const result = await build({
    entryPoints: [`${ROOT}${entry}`],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    tsconfig: `${ROOT}tsconfig.json`,
    logLevel: 'silent',
  })
  return Object.keys(result.metafile.inputs)
}

describe('the pack generator', () => {
  it('imports neither the runtime registry nor a committed artifact', async () =>
    expect(
      (await inputsOf('scripts/packs/generate.ts')).filter((input) =>
        RUNTIME.some((pattern) => pattern.test(input)),
      ),
    ).toEqual([]))
})
