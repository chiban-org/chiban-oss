import { and, desc, eq, isNotNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { configVersions } from '@/db/schema'
import {
  conditionHolds,
  defaultOptionValues,
  normaliseLocalOptions,
} from '@/features/localOptions/evaluate'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { loadPack } from '@/features/packs/loadPack'
import type { LocalOptionCondition, LocalOptionValues } from '@/features/packs/schema'

export type OpenState = { kind: 'open' } | { kind: 'closed'; since: Date | null }

export async function openState(
  db: DbOrTx,
  isOpen: (values: LocalOptionValues) => boolean,
  signal: AbortSignal,
): Promise<OpenState> {
  signal.throwIfAborted()
  const decl = loadPack().localOptions
  const open = (body: unknown) =>
    isOpen(normaliseLocalOptions(body as LocalOptionsBody, decl).values)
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
  const packDefaultOpen = isOpen(defaultOptionValues(decl))
  const [current] = published
  if (current === undefined) {
    return packDefaultOpen ? { kind: 'open' } : { kind: 'closed', since: null }
  }
  if (open(current.body)) return { kind: 'open' }
  let since: Date | null = null
  for (const row of published) {
    if (open(row.body)) return { kind: 'closed', since }
    since = row.publishedAt
  }
  return { kind: 'closed', since: packDefaultOpen ? since : null }
}

export function openForCase(state: OpenState, caseCreatedAt: Date): boolean {
  if (state.kind === 'open') return true
  return state.since !== null && caseCreatedAt < state.since
}

function allHold(conditions: readonly LocalOptionCondition[]) {
  const decl = loadPack().localOptions
  return (values: LocalOptionValues) => conditions.every((c) => conditionHolds(c, values, decl))
}

export async function conditionsOpenForCase(
  db: DbOrTx,
  conditions: readonly LocalOptionCondition[],
  caseCreatedAt: Date,
  signal: AbortSignal,
): Promise<boolean> {
  return openForCase(await openState(db, allHold(conditions), signal), caseCreatedAt)
}

export async function conditionsOpenNow(
  db: DbOrTx,
  conditions: readonly LocalOptionCondition[],
  signal: AbortSignal,
): Promise<boolean> {
  return (await openState(db, allHold(conditions), signal)).kind === 'open'
}
