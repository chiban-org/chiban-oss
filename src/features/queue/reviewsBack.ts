import { and, type SQL, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { type PinnedState, statesDecidedFrom } from '@/features/queue/purposeStates'
import type { FlagFilter } from '@/features/queue/queueParams'
import type { CivilDate } from '@/types/civilDate'

export const ACTIVE_ASSIGNMENT = sql`select 1 from review_assignments ra
  where ra.application_id = ${applications.id} and ra.removed_at is null
    and ra.reviewer_user_id is not null`

const REVIEWS_ANSWERED = sql`(exists (${ACTIVE_ASSIGNMENT})
  and not exists (${ACTIVE_ASSIGNMENT} and ra.status = 'pending'))`

export function pinnedIn(states: readonly PinnedState[]): SQL {
  if (states.length === 0) return sql`false`
  const tuples = states.map((e) => sql`(${e.lifecycleKey}, ${e.lifecycleVersion}, ${e.state})`)
  return sql`((${applications.lifecycleKey}, ${applications.lifecycleVersion}, ${applications.state}) in (${sql.join(tuples, sql`, `)}))`
}

function idIn(ids: readonly string[]): SQL {
  if (ids.length === 0) return sql`false`
  return sql`${applications.id} in (${sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  )})`
}

export function reviewsBackClause(decidableNow: readonly string[]): SQL {
  const { unconditional } = statesDecidedFrom()
  const decidable = sql`(${applications.lifecycleKey} is null or ${pinnedIn(unconditional)} or ${idIn(decidableNow)})`
  return sql`(${applications.stateCategory} = 'open' and ${decidable} and ${REVIEWS_ANSWERED})`
}

export function asksReviewsBack(flags: readonly FlagFilter[] | undefined): boolean {
  return (flags ?? []).includes('reviewed')
}

export async function decidableNowIds(
  db: DbOrTx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  const { conditional } = statesDecidedFrom()
  if (conditional.length === 0) return []
  signal.throwIfAborted()
  const candidates = await db
    .select({
      id: applications.id,
      lifecycleKey: applications.lifecycleKey,
      lifecycleVersion: applications.lifecycleVersion,
      state: applications.state,
    })
    .from(applications)
    .where(
      and(sql`${applications.stateCategory} = 'open'`, pinnedIn(conditional), REVIEWS_ANSWERED),
    )
  const ready: string[] = []
  for (const row of candidates) {
    const pinned = conditional.find(
      (c) =>
        c.lifecycleKey === row.lifecycleKey &&
        c.lifecycleVersion === row.lifecycleVersion &&
        c.state === row.state,
    )
    if (pinned === undefined) continue
    const facts = await loadFactContext(db, { kind: 'application', id: row.id }, signal)
    const at = { ...facts, today, moveOn: today }
    if (pinned.when.some((when) => evaluateCondition(at, when))) ready.push(row.id)
  }
  return ready
}
