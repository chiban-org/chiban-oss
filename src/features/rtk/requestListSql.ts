import { getTableName, type SQL, sql } from 'drizzle-orm'
import { clocks, rtkRequests } from '@/db/schema'
import { recordsLifecycleOf } from '@/features/rtk/recordsMove'
import { ACKNOWLEDGED_OUTCOME, TIME_STATEMENT_EVENT } from '@/features/rtk/recordsMoveEffects'
import { ACKNOWLEDGED_FILTER, type RequestStatusFilter } from '@/features/rtk/requestListParams'

const REQUEST_ID = sql`${sql.identifier(getTableName(rtkRequests))}.${sql.identifier('id')}`

const DATED_REQUEST_CLOCK = sql`c.case_kind = 'records_request' and c.case_id = ${REQUEST_ID} and c.current_due is not null`

function dueIfRunning(pick: SQL, order: SQL): SQL {
  return sql`(select p.current_due from (select c.current_due, c.status from ${clocks} c where ${DATED_REQUEST_CLOCK} and ${pick} order by ${order} limit 1) p where p.status in ('running', 'overdue'))`
}

const LATEST_STATED = dueIfRunning(
  sql`c.start_event = ${TIME_STATEMENT_EVENT}`,
  sql`c.started_by_event_seq desc nulls last, c.created_at desc, c.id desc`,
)

const FIRST_RESPONSE = dueIfRunning(
  sql`c.start_event <> ${TIME_STATEMENT_EVENT}`,
  sql`c.started_by_event_seq asc nulls first, c.created_at asc, c.id asc`,
)

export const OPEN_DUE = sql<string | null>`coalesce(${LATEST_STATED}, ${FIRST_RESPONSE})`

const ACKNOWLEDGED_ONLY = sql`${rtkRequests.firstResponseKind} = ${ACKNOWLEDGED_OUTCOME}`
const DECIDED = sql`${rtkRequests.stateCategory} = 'decided'`

export function stateOrder(): SQL {
  const keys = recordsLifecycleOf().states.map((s) => sql`${s.key}`)
  return sql`array_position(array[${sql.join(keys, sql`, `)}]::text[], ${rtkRequests.state})`
}

export function statusClause(value: RequestStatusFilter): SQL {
  if (value === ACKNOWLEDGED_FILTER) return sql`(${DECIDED} and ${ACKNOWLEDGED_ONLY})`
  const declared = recordsLifecycleOf().states.find((s) => s.key === value)
  if (declared?.category === 'decided') {
    return sql`(${rtkRequests.state} = ${value} and ${rtkRequests.firstResponseKind} is distinct from ${ACKNOWLEDGED_OUTCOME})`
  }
  return sql`${rtkRequests.state} = ${value}`
}
