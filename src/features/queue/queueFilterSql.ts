import { inArray, type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import { applications, projects, reviewAssignments, users } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import { unpinnedStatesEnteredBy } from '@/features/applications/applicationStage'
import type { Actor } from '@/features/auth/actor'
import { anyOf, whereAll } from '@/features/dataTable/facets'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { STATE_CATEGORIES, type StateCategory } from '@/features/packs/schema/stateCategories'
import {
  type PinnedState,
  statesDecidedFrom,
  statesEnteredBy,
} from '@/features/queue/purposeStates'
import type {
  AssignedFilter,
  DueFilter,
  FlagFilter,
  QueueSortKey,
} from '@/features/queue/queueParams'
import {
  DEADLINE_OPEN,
  EARLIEST_DUE,
  FEES_DUE,
  preservationIncompleteFor,
  UNKNOWN_PAYMENT,
} from '@/features/queue/queueSql'
import {
  NEEDS_ACTION_CATEGORIES,
  QUEUE_STATUSES,
  type QueueStatus,
  type StatusTab,
  statesForTab,
} from '@/features/queue/stateScopes'
import type { WorkQueueFilters } from '@/features/queue/workQueue'
import { addDays, type CivilDate } from '@/types/civilDate'

export const DUE_WEEK_DAYS = 7

const NEEDS_ACTION = sql`((${inArray(applications.stateCategory, [...NEEDS_ACTION_CATEGORIES])} and ${applications.state} <> 'draft')
  or (${applications.state} <> 'draft' and ${DEADLINE_OPEN}))`

const ACTIVE_ASSIGNMENT = sql`select 1 from review_assignments ra
  where ra.application_id = ${applications.id} and ra.removed_at is null
    and ra.reviewer_user_id is not null`

function reviewsBack(): SQL {
  const decidable = sql`(${applications.lifecycleKey} is null or ${pinnedIn(statesDecidedFrom())})`
  return sql`(${applications.stateCategory} = 'open' and ${decidable}
  and exists (${ACTIVE_ASSIGNMENT})
  and not exists (${ACTIVE_ASSIGNMENT} and ra.status = 'pending'))`
}

export function dueClause(value: DueFilter, today: CivilDate): SQL {
  switch (value) {
    case 'overdue':
      return sql`${EARLIEST_DUE} < ${today}::date`
    case 'week':
      return sql`(${EARLIEST_DUE} >= ${today}::date and ${EARLIEST_DUE} <= ${addDays(today, DUE_WEEK_DAYS)}::date)`
    case 'none':
      return sql`${EARLIEST_DUE} is null`
  }
}

export function assignedClause(value: AssignedFilter, actor: Actor): SQL {
  return value === 'me'
    ? sql`(${applications.responsibleUserId} = ${actor.userId}
        or exists (${ACTIVE_ASSIGNMENT} and ra.reviewer_user_id = ${actor.userId}))`
    : sql`(${applications.responsibleUserId} is null and not exists (${ACTIVE_ASSIGNMENT}))`
}

export function flagClause(value: FlagFilter, actor: Actor): SQL {
  switch (value) {
    case 'fees':
      return sql`${FEES_DUE} > 0`
    case 'payment':
      return UNKNOWN_PAYMENT
    case 'preservation':
      return preservationIncompleteFor(actor)
    case 'reviewed':
      return reviewsBack()
  }
}

function pinnedIn(states: readonly PinnedState[]): SQL {
  if (states.length === 0) return sql`false`
  const tuples = states.map((e) => sql`(${e.lifecycleKey}, ${e.lifecycleVersion}, ${e.state})`)
  return sql`((${applications.lifecycleKey}, ${applications.lifecycleVersion}, ${applications.state}) in (${sql.join(tuples, sql`, `)}))`
}

function enteredBy(purpose: 'suspend' | 'expire'): SQL {
  const unpinned = unpinnedStatesEnteredBy(purpose)
  const core =
    unpinned.length === 0
      ? sql`false`
      : sql`(${applications.lifecycleKey} is null and ${inArray(applications.state, unpinned)})`
  return sql`(${pinnedIn(statesEnteredBy(purpose))} or ${core})`
}

function statusClause(status: QueueStatus): SQL {
  switch (status) {
    case 'draft':
      return sql`${applications.state} = ${PRE_FILING_STATE}`
    case 'submitted':
      return sql`(${categoryClause('intake')} and ${applications.state} <> ${PRE_FILING_STATE})`
    case 'under_review':
      return categoryClause('open')
    case 'decided':
      return categoryClause('decided')
    case 'issued':
      return sql`(${categoryClause('active')} and not ${enteredBy('suspend')})`
    case 'suspended':
      return sql`(${categoryClause('active')} and ${enteredBy('suspend')})`
    case 'closed':
      return categoryClause('closed_approved')
    case 'denied':
      return categoryClause('closed_denied')
    case 'withdrawn':
      return sql`(${categoryClause('closed_other')} and not ${enteredBy('expire')})`
    case 'expired':
      return sql`(${categoryClause('closed_other')} and ${enteredBy('expire')})`
  }
}

export function statusesClause(states: readonly QueueStatus[]): SQL {
  if (states.length === 0) return sql`false`
  if (QUEUE_STATUSES.every((status) => states.includes(status))) return sql`true`
  return sql`(${sql.join(states.map(statusClause), sql` or `)})`
}

function statesClause(states: readonly QueueStatus[] | undefined): SQL {
  return states === undefined ? NEEDS_ACTION : statusesClause(states)
}

export function categoryClause(category: StateCategory): SQL {
  return sql`${applications.stateCategory} = ${category}`
}

export function tabClause(tab: StatusTab): SQL {
  return statesClause(statesForTab(tab))
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export function scopeClauses(actor: Actor, filters: WorkQueueFilters): (SQL | undefined)[] {
  const search = filters.numberContains ?? ''
  return [
    applicationVisibleTo(actor),
    search === '' ? undefined : sql`${applications.number} ilike ${`%${escapeLike(search)}%`}`,
  ]
}

export type QueueGroup = 'stage' | 'state' | 'category' | 'due' | 'assigned' | 'types' | 'flags'

export function groupClauses(
  actor: Actor,
  filters: WorkQueueFilters,
  today: CivilDate,
): ReadonlyMap<QueueGroup, SQL | undefined> {
  const types = filters.typeKeys ?? []
  const stateKeys = filters.stateKeys ?? []
  const categories = filters.categories ?? []
  return new Map<QueueGroup, SQL | undefined>([
    ['stage', statesClause(filters.states)],
    ['state', stateKeys.length === 0 ? undefined : statusesClause(stateKeys)],
    [
      'category',
      categories.length === 0 ? undefined : inArray(applications.stateCategory, categories),
    ],
    ['due', anyOf((filters.due ?? []).map((v) => dueClause(v, today)))],
    ['assigned', anyOf((filters.assigned ?? []).map((v) => assignedClause(v, actor)))],
    ['types', types.length === 0 ? undefined : inArray(applications.applicationTypeKey, types)],
    ['flags', anyOf((filters.flags ?? []).map((v) => flagClause(v, actor)))],
  ])
}

export function queueWhere(
  actor: Actor,
  filters: WorkQueueFilters,
  today: CivilDate,
  except?: QueueGroup,
): SQL {
  return whereAll(scopeClauses(actor, filters), groupClauses(actor, filters, today), except)
}

const CATEGORY_RANK = sql`array_position(array[${sql.join(
  STATE_CATEGORIES.map((category) => sql`${category}`),
  sql`, `,
)}]::text[], ${applications.stateCategory})`

const STATUS_KEY_RANK = sql`coalesce(array_position(array[${sql.join(
  QUEUE_STATUSES.map((state) => sql`${state}`),
  sql`, `,
)}]::text[], ${applications.state}), 0)`

export const STATUS_ORDER = sql`(${CATEGORY_RANK} * 100 + ${STATUS_KEY_RANK})`

const FIRST_REVIEWER = sql`(select min(${users.displayName}) from ${reviewAssignments}
  join ${users} on ${users.id} = ${reviewAssignments.reviewerUserId}
  where ${reviewAssignments.applicationId} = ${applications.id}
    and ${reviewAssignments.removedAt} is null)`

export const RESPONSIBLE_NAME = sql<string | null>`(select ${users.displayName} from ${users}
  where ${users.id} = ${applications.responsibleUserId})`

const PARCEL_DISPLAY_ID = sql`(
  select a.value from parcel_aliases a
  join parcel_id_formats f on f.key = a.format and f.is_display
  join projects pr on pr.parcel_id = a.parcel_id
  where pr.id = ${applications.projectId}
  order by (a.status = 'active') desc, a.value limit 1)`

export const QUEUE_SORT_COLUMNS: Readonly<Record<QueueSortKey, SQLWrapper>> = {
  number: applications.number,
  project: projects.title,
  parcel: PARCEL_DISPLAY_ID,
  status: STATUS_ORDER,
  due: EARLIEST_DUE,
  fees: FEES_DUE,
  reviewers: FIRST_REVIEWER,
  responsible: RESPONSIBLE_NAME,
  received: applications.receivedDate,
}

export const QUEUE_TIEBREAK: readonly SQL[] = [
  sql`${EARLIEST_DUE} asc nulls last`,
  sql`${applications.receivedDate} asc nulls last`,
  sql`${applications.id} asc`,
]
