import type { DbOrTx } from '@/db/client'
import { getPublished } from '@/features/config/store'
import {
  classificationOpen,
  defaultLocalOptionsBody,
  normaliseLocalOptions,
} from '@/features/localOptions/evaluate'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { loadPack } from '@/features/packs/loadPack'

export async function getLocalOptions(db: DbOrTx, signal: AbortSignal): Promise<LocalOptionsBody> {
  const decl = loadPack().localOptions
  const published = await getPublished(db, 'local_options', 'default', signal)
  if (published === null) return defaultLocalOptionsBody(decl)
  return normaliseLocalOptions(published.body as LocalOptionsBody, decl)
}

export async function intakeOpenNow(
  db: DbOrTx,
  classification: string | undefined,
  signal: AbortSignal,
): Promise<boolean> {
  const body = await getLocalOptions(db, signal)
  return classificationOpen(classification, body.values, loadPack().localOptions)
}
