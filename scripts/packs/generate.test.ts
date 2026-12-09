import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { emitToTemp } from '@/test/packSource'
import { XX_PACK } from '@/test/packs/xx'
import { artifactIssues, generate, packFolders } from './generate'

const temps: string[] = []
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true })
})

function packsRoot(folders: Record<string, Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'packs-generate-'))
  temps.push(root)
  for (const [id, files] of Object.entries(folders)) {
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(root, 'packs', id, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, text)
    }
  }
  return root
}

const RUNTIME_PACK = {
  'index.ts': 'export {}\n',
  'code.ts': 'export const PACK_CODE = null\n',
  'generated/source.json': '{}\n',
}
const MISSING = 'packs/gone/pack.yaml: missing; packs/gone/index.ts loads a generated artifact'

describe('a runtime pack without pack.yaml', () => {
  it('is listed, so its freshness is checked', () =>
    expect(packFolders(packsRoot({ gone: RUNTIME_PACK }))).toEqual(['gone']))
  it('fails generation and the freshness check', async () => {
    const root = packsRoot({ good: emitToTemp(XX_PACK), gone: RUNTIME_PACK })
    expect(await generate(root)).toEqual({ exitCode: 1, out: [], err: [MISSING] })
    expect(await artifactIssues(root, 'gone')).toEqual([MISSING])
    expect(existsSync(path.join(root, 'packs/good/generated'))).toBe(false)
  })
})

describe('writing the artifacts', () => {
  it('leaves every artifact as it was when one cannot be written', async () => {
    const root = packsRoot({
      a: { ...emitToTemp(XX_PACK), 'generated/source.json': 'old a\n' },
      b: emitToTemp(XX_PACK),
    })
    mkdirSync(path.join(root, 'packs/b/generated/source.json'), { recursive: true })
    const result = await generate(root)
    expect(result).toMatchObject({ exitCode: 1, out: [] })
    expect(result.err).toEqual([expect.stringMatching(/^packs\/b\/generated\/source\.json: /)])
    expect(readFileSync(path.join(root, 'packs/a/generated/source.json'), 'utf8')).toBe('old a\n')
    expect(existsSync(path.join(root, 'packs/a/generated/source.d.json.ts'))).toBe(false)
  })
  it('puts back the artifacts already written when a later write fails', async () => {
    const root = packsRoot({
      a: { ...emitToTemp(XX_PACK), 'generated/source.json': 'old a\n' },
      b: { ...emitToTemp(XX_PACK), 'generated/source.json': 'old b\n' },
    })
    chmodSync(path.join(root, 'packs/b/generated/source.json'), 0o444)
    const result = await generate(root)
    expect(result.err).toEqual([expect.stringMatching(/^packs\/b\/generated\/source\.json: /)])
    expect(readFileSync(path.join(root, 'packs/a/generated/source.json'), 'utf8')).toBe('old a\n')
    expect(existsSync(path.join(root, 'packs/a/generated/source.d.json.ts'))).toBe(false)
  })
})
