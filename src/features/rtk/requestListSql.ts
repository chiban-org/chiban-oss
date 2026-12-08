import { getTableName, type SQL, sql } from 'drizzle-orm'
import { clocks, rtkRequests } from '@/db/schema'
import { recordsLifecycleOf } from '@/features/rtk/recordsMove'
import { ACKNOWLEDGED_OUTCOME } from '@/features/rtk/recordsMoveEffects'
import { ACKNOWLEDGED_FILTER, type RequestStatusFilter } from '@/features/rtk/requestListParams'

const REQUEST_ID = sql`${sql.identifier(getTableName(rtkRequests))}.${sql.identifier('id')}`

export const OPEN_DUE = sql<
  string | null
>`(select c.current_due from ${clocks} c where c.case_kind = 'records_request' and c.case_id = ${REQUEST_ID} and c.status in ('running', 'overdue') order by c.started_by_event_seq desc nulls last limit 1)`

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
