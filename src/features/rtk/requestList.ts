import { type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { type RtkStatus, rtkRequests } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { anyOf, countFacets, facet, whereAll } from '@/features/dataTable/facets'
import { defaultSort, type SortState } from '@/features/dataTable/sort'
import { orderBySql } from '@/features/dataTable/sortSql'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { DUE_WEEK_DAYS } from '@/features/queue/queueFilterSql'
import { DUE_FILTERS, type DueFilter } from '@/features/queue/queueParams'
import { rtkRequestVisibleTo } from '@/features/rtk/access'
import {
  REQUEST_SORT,
  type RequestListFilters,
  type RequestSortKey,
  requestStatusFilters,
} from '@/features/rtk/requestListParams'
import { OPEN_DUE, stateOrder, statusClause } from '@/features/rtk/requestListSql'
import { requestStateLabel } from '@/features/rtk/requestStage'
import { townToday } from '@/features/town/today'
import { addDays, type CivilDate } from '@/types/civilDate'

export interface RtkListRow {
  id: string
  number: string
  receivedOn: CivilDate
  description: string
  status: RtkStatus
  state: string
  stateLabel: string
  stateCategory: StateCategory
  dueOn: CivilDate | null
  requesterName: string | null
  firstResponseKind: string | null
}

export interface RtkRequestPage {
  rows: RtkListRow[]
  total: number
  offset: number
  prevOffset: number | null
  nextOffset: number | null
}

export interface RtkRequestFacets {
  statuses: ReadonlyMap<string, number>
  due: ReadonlyMap<string, number>
}

type ListGroup = 'statuses' | 'due'

const NO_DUE = '9999-12-31'

function sortColumns(): Readonly<Record<RequestSortKey, SQLWrapper>> {
  return {
    number: rtkRequests.number,
    asked: rtkRequests.description,
    received: rtkRequests.receivedOn,
    status: stateOrder(),
    due: OPEN_DUE,
  }
}

const TIEBREAK: readonly SQL[] = [
  sql`coalesce(${OPEN_DUE}, ${NO_DUE}::date) asc`,
  sql`${rtkRequests.id} asc`,
]

function dueClause(value: DueFilter, today: CivilDate): SQL {
  switch (value) {
    case 'overdue':
      return sql`${OPEN_DUE} < ${today}::date`
    case 'week':
      return sql`(${OPEN_DUE} >= ${today}::date and ${OPEN_DUE} <= ${addDays(today, DUE_WEEK_DAYS)}::date)`
    case 'none':
      return sql`${OPEN_DUE} is null`
  }
}

function groupClauses(filters: RequestListFilters, today: CivilDate) {
  return new Map<ListGroup, SQL | undefined>([
    ['statuses', anyOf((filters.statuses ?? []).map(statusClause))],
    ['due', anyOf((filters.due ?? []).map((value) => dueClause(value, today)))],
  ])
}

function listWhere(
  actor: Actor,
  filters: RequestListFilters,
  today: CivilDate,
  except?: ListGroup,
) {
  return whereAll([rtkRequestVisibleTo(actor)], groupClauses(filters, today), except)
}

export async function listRtkRequestPage(
  db: Db,
  actor: Actor,
  input: {
    filters: RequestListFilters
    sort?: SortState<RequestSortKey>
    limit: number
    offset: number
    today?: CivilDate
  },
  signal: AbortSignal,
): Promise<RtkRequestPage> {
  signal.throwIfAborted()
  const today = input.today ?? (await townToday(db, new Date(), signal))
  const where = listWhere(actor, input.filters, today)
  const sort = input.sort ?? defaultSort(REQUEST_SORT)
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(rtkRequests).where(where)
  const rows = await db
    .select({
      id: rtkRequests.id,
      number: rtkRequests.number,
      receivedOn: rtkRequests.receivedOn,
      description: rtkRequests.description,
      status: rtkRequests.status,
      state: rtkRequests.state,
      stateCategory: rtkRequests.stateCategory,
      lifecycleKey: rtkRequests.lifecycleKey,
      lifecycleVersion: rtkRequests.lifecycleVersion,
      dueOn: OPEN_DUE,
      requesterName: rtkRequests.requesterName,
      firstResponseKind: rtkRequests.firstResponseKind,
    })
    .from(rtkRequests)
    .where(where)
    .orderBy(...orderBySql(sort, sortColumns(), TIEBREAK))
    .limit(input.limit + 1)
    .offset(input.offset)
  return {
    rows: rows.slice(0, input.limit).map(({ lifecycleKey, lifecycleVersion, ...r }) => ({
      ...r,
      stateLabel: requestStateLabel({ lifecycleKey, lifecycleVersion, state: r.state }),
      receivedOn: r.receivedOn as CivilDate,
      dueOn: r.dueOn as CivilDate | null,
    })),
    total: count?.n ?? 0,
    offset: input.offset,
    prevOffset: input.offset === 0 ? null : Math.max(0, input.offset - input.limit),
    nextOffset: rows.length > input.limit ? input.offset + input.limit : null,
  }
}

export async function rtkRequestFacets(
  db: Db,
  actor: Actor,
  input: { filters: RequestListFilters; today?: CivilDate },
  signal: AbortSignal,
): Promise<RtkRequestFacets> {
  signal.throwIfAborted()
  const today = input.today ?? (await townToday(db, new Date(), signal))
  const counts = await countFacets(db, {
    table: rtkRequests,
    scope: rtkRequestVisibleTo(actor),
    others: (group: ListGroup) => listWhere(actor, input.filters, today, group),
    facets: [
      facet('statuses', requestStatusFilters(), statusClause),
      facet('due', DUE_FILTERS, (value) => dueClause(value, today)),
    ],
  })
  return { statuses: counts.get('statuses') ?? new Map(), due: counts.get('due') ?? new Map() }
}
