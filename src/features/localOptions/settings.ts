import type { DbOrTx } from '@/db/client'
import { getPublished } from '@/features/config/store'
import { defaultLocalOptionsBody, normaliseLocalOptions } from '@/features/localOptions/evaluate'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { activePack } from '@/features/packs/registry'

export async function getLocalOptions(db: DbOrTx, signal: AbortSignal): Promise<LocalOptionsBody> {
  const decl = activePack().manifest.localOptions
  const published = await getPublished(db, 'local_options', 'default', signal)
  if (published === null) return defaultLocalOptionsBody(decl)
  return normaliseLocalOptions(published.body as LocalOptionsBody, decl)
}
