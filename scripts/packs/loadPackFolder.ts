import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PackCode } from '@/features/packs/source/packCode'
import { type LoadResult, loadPackFiles } from './loadPackFiles'
import { packInvalid } from './yaml/sourceIssues'

const GENERATED = 'generated'
const YAML_FILE = /\.yaml$/

async function yamlFiles(dir: string, under = ''): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(path.join(dir, under), { withFileTypes: true })) {
    const relative = under === '' ? entry.name : `${under}/${entry.name}`
    if (entry.isDirectory() && relative !== GENERATED)
      found.push(...(await yamlFiles(dir, relative)))
    else if (entry.isFile() && YAML_FILE.test(entry.name)) found.push(relative)
  }
  return found
}

export async function readPackFiles(dir: string): Promise<Map<string, string>> {
  const names = await yamlFiles(dir)
  return new Map(
    await Promise.all(
      names.map(async (name) => [name, await readFile(path.join(dir, name), 'utf8')] as const),
    ),
  )
}

function isPackCode(value: unknown): value is PackCode {
  return (
    typeof value === 'object' && value !== null && 'holidays' in value && 'remediations' in value
  )
}

export async function packCodeOf(dir: string): Promise<PackCode | null> {
  const file = path.join(dir, 'code.ts')
  if (!existsSync(file)) return null
  const loaded = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as {
    PACK_CODE?: unknown
  }
  return isPackCode(loaded.PACK_CODE) ? loaded.PACK_CODE : null
}

export async function loadPackFolder(
  dir: string,
  label = `packs/${path.basename(dir)}`,
): Promise<LoadResult> {
  const code = await packCodeOf(dir)
  if (code === null) {
    return { ok: false, error: packInvalid([`${label}/code.ts: exports no PACK_CODE`]) }
  }
  return loadPackFiles(label, await readPackFiles(dir), code)
}
