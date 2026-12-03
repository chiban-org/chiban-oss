import { and, desc, eq, isNotNull, lte } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { configVersions } from '@/db/schema'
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

export async function getLocalOptionsAt(
  db: DbOrTx,
  at: Date,
  signal: AbortSignal,
): Promise<LocalOptionsBody> {
  signal.throwIfAborted()
  const decl = loadPack().localOptions
  const [published] = await db
    .select({ body: configVersions.body })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, 'local_options'),
        eq(configVersions.key, 'default'),
        isNotNull(configVersions.publishedAt),
        lte(configVersions.publishedAt, at),
      ),
    )
    .orderBy(desc(configVersions.publishedAt))
    .limit(1)
  if (published === undefined) return defaultLocalOptionsBody(decl)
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
