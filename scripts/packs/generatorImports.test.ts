import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const ENTRY = 'scripts/packs/generate.ts'
const RUNTIME = [/^src\/features\/packs\/registry\.ts$/, /^packs\/[^/]+\/generated\/source\.json$/]
const LOADED_AT_IMPORT = new Set(['import-statement', 'require-call'])

async function loadedAtImport(entry: string): Promise<string[]> {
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
  const inputs = new Map(Object.entries(result.metafile.inputs))
  const seen = new Set([entry])
  const queue = [entry]
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const edge of inputs.get(file)?.imports ?? []) {
      if (edge.external || !LOADED_AT_IMPORT.has(edge.kind) || seen.has(edge.path)) continue
      seen.add(edge.path)
      queue.push(edge.path)
    }
  }
  return [...seen]
}

describe('the pack generator', () => {
  it('loads neither the runtime registry nor a committed artifact when imported', async () =>
    expect(
      (await loadedAtImport(ENTRY)).filter((input) => RUNTIME.some((p) => p.test(input))),
    ).toEqual([]))
})
