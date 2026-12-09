import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACK_CODE as KY_CODE } from '@packs/ky/code'
import { PACK_CODE as ME_CODE } from '@packs/me/code'
import { PACK_CODE as NH_CODE } from '@packs/nh/code'
import type { PackCode } from '@/features/packs/source/packCode'
import { type LoadResult, loadPackFiles } from './loadPackFiles'
import { readPackFiles } from './loadPackFolder'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const CODES: ReadonlyMap<string, PackCode> = new Map<string, PackCode>([
  ['nh', NH_CODE],
  ['me', ME_CODE],
  ['ky', KY_CODE],
])

export type FilePatch = Readonly<Record<string, (text: string) => string>>

export async function loadStatePack(
  id: 'nh' | 'me' | 'ky',
  patch: FilePatch = {},
  code: PackCode = CODES.get(id) as PackCode,
): Promise<LoadResult> {
  const files = await readPackFiles(path.join(ROOT, 'packs', id))
  for (const [file, edit] of Object.entries(patch)) files.set(file, edit(files.get(file) ?? ''))
  return loadPackFiles(`packs/${id}`, files, code)
}

export function issuesOf(result: LoadResult): unknown {
  return result.ok ? [] : result.error.context.issues
}
