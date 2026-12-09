import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PackCode } from '@/features/packs/source/packCode'
import { type LoadResult, loadPackFiles } from './loadPackFiles'
import { packCodeOf, readPackFiles } from './loadPackFolder'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

export type FilePatch = Readonly<Record<string, (text: string) => string>>

export async function loadStatePack(
  id: 'nh' | 'me' | 'ky',
  patch: FilePatch = {},
  code?: PackCode,
): Promise<LoadResult> {
  const dir = path.join(ROOT, 'packs', id)
  const files = await readPackFiles(dir)
  for (const [file, edit] of Object.entries(patch)) files.set(file, edit(files.get(file) ?? ''))
  return loadPackFiles(`packs/${id}`, files, code ?? ((await packCodeOf(dir)) as PackCode))
}

export function issuesOf(result: LoadResult): unknown {
  return result.ok ? [] : result.error.context.issues
}
