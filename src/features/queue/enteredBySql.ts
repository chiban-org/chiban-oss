import { type SQL, sql } from 'drizzle-orm'
import { applications } from '@/db/schema'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { enteredCurrentState } from '@/features/lifecycle/versions/enteredStateSql'
import {
  movesWithPurpose,
  statesEnteredBy,
  statesEnteredByRecordedMove,
} from '@/features/queue/purposeStates'
import { pinnedIn } from '@/features/queue/reviewsBack'

function latestEntryWith(purpose: MovePurpose): SQL {
  const moves = movesWithPurpose(purpose)
  if (moves.length === 0) return sql`false`
  const tuples = moves.map(
    (m) => sql`(${m.lifecycleKey}, ${m.lifecycleVersion}::int, ${m.transitionKey})`,
  )
  return sql`exists (
    select 1 from (
      select ct.lifecycle_key, ct.lifecycle_version, ct.transition_key
      from case_transitions ct
      where ct.case_kind = 'application'
        and ct.case_id = ${applications.id}
        and ct.superseded_by is null
        and ${enteredCurrentState(sql`ct`, applications)}
      order by ct.seq desc
      limit 1
    ) latest
    where (latest.lifecycle_key, latest.lifecycle_version, latest.transition_key)
      in (${sql.join(tuples, sql`, `)})
  )`
}

export function enteredByClause(purpose: MovePurpose): SQL {
  const recorded = statesEnteredByRecordedMove()
  const known = pinnedIn(statesEnteredBy(purpose))
  if (recorded.length === 0) return known
  return sql`(${known} or (${pinnedIn(recorded)} and ${latestEntryWith(purpose)}))`
}
