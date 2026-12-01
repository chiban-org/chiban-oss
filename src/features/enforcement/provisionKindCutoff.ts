import { and, desc, eq, isNotNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { configVersions } from '@/db/schema'
import {
  defaultOptionValues,
  normaliseLocalOptions,
  provisionKindOpen,
} from '@/features/localOptions/evaluate'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { loadPack } from '@/features/packs/loadPack'
import type { GateableProvisionKind } from '@/features/packs/schema'

type KindState = { kind: 'enforced' } | { kind: 'dropped'; since: Date | null }

async function kindState(
  db: DbOrTx,
  kind: GateableProvisionKind,
  signal: AbortSignal,
): Promise<KindState> {
  signal.throwIfAborted()
  const decl = loadPack().localOptions
  const open = (body: unknown) =>
    provisionKindOpen(kind, normaliseLocalOptions(body as LocalOptionsBody, decl).values, decl)
  const published = await db
    .select({ body: configVersions.body, publishedAt: configVersions.publishedAt })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, 'local_options'),
        eq(configVersions.key, 'default'),
        isNotNull(configVersions.publishedAt),
      ),
    )
    .orderBy(desc(configVersions.publishedAt))
  const packDefaultOpen = provisionKindOpen(kind, defaultOptionValues(decl), decl)
  const [current] = published
  if (current === undefined) {
    return packDefaultOpen ? { kind: 'enforced' } : { kind: 'dropped', since: null }
  }
  if (open(current.body)) return { kind: 'enforced' }
  let since: Date | null = null
  for (const row of published) {
    if (open(row.body)) return { kind: 'dropped', since }
    since = row.publishedAt
  }
  return { kind: 'dropped', since: packDefaultOpen ? since : null }
}

export async function provisionKindOpenFor(
  db: DbOrTx,
  kind: GateableProvisionKind,
  caseCreatedAt: Date,
  signal: AbortSignal,
): Promise<boolean> {
  const state = await kindState(db, kind, signal)
  if (state.kind === 'enforced') return true
  return state.since !== null && caseCreatedAt < state.since
}

export async function provisionKindEnforced(
  db: DbOrTx,
  kind: GateableProvisionKind,
  signal: AbortSignal,
): Promise<boolean> {
  return (await kindState(db, kind, signal)).kind === 'enforced'
}
