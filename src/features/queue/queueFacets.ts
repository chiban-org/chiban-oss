import { and, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import { typeFacetOptions } from '@/features/applications/typeFacets'
import type { Actor } from '@/features/auth/actor'
import { countFacets, facet } from '@/features/dataTable/facets'
import type { FilterOption } from '@/features/dataTable/quickFilters'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import {
  assignedClause,
  categoryClause,
  dueClause,
  flagClause,
  type QueueGroup,
  queueWhere,
  scopeClauses,
  statusesClause,
  tabClause,
} from '@/features/queue/queueFilterSql'
import { ASSIGNED_FILTERS, DUE_FILTERS, FLAG_FILTERS } from '@/features/queue/queueParams'
import { decidableNowIds } from '@/features/queue/reviewsBack'
import { QUEUE_STATUSES, STATUS_TABS } from '@/features/queue/stateScopes'
import type { WorkQueueFilters } from '@/features/queue/workQueue'
import { townToday } from '@/features/town/today'

export interface QueueFacets {
  stages: ReadonlyMap<string, number>
  states: ReadonlyMap<string, number>
  categories: ReadonlyMap<string, number>
  due: ReadonlyMap<string, number>
  assigned: ReadonlyMap<string, number>
  flags: ReadonlyMap<string, number>
  types: FilterOption[]
}

export async function queueFacets(
  db: DbOrTx,
  actor: Actor,
  input: { filters: WorkQueueFilters; now?: Date },
  signal: AbortSignal,
): Promise<QueueFacets> {
  const { filters } = input
  const today = await townToday(db, input.now ?? new Date(), signal)
  const decidableNow = await decidableNowIds(db, today, signal)
  const at = { today, decidableNow }
  const others = (group: QueueGroup) =>
    group === 'stage'
      ? queueWhere(actor, { ...filters, stateKeys: [] }, at, group)
      : queueWhere(actor, filters, at, group)
  const scope = and(...scopeClauses(actor, filters)) ?? sql`true`
  const counts = await countFacets(db, {
    table: applications,
    scope,
    others,
    facets: [
      facet('stage', STATUS_TABS, tabClause),
      facet('state', QUEUE_STATUSES, (v) => statusesClause([v])),
      facet('category', STATE_CATEGORIES, categoryClause),
      facet('due', DUE_FILTERS, (v) => dueClause(v, today)),
      facet('assigned', ASSIGNED_FILTERS, (v) => assignedClause(v, actor)),
      facet('flags', FLAG_FILTERS, (v) => flagClause(v, actor, decidableNow)),
    ],
  })
  return {
    stages: counts.get('stage') ?? new Map(),
    states: counts.get('state') ?? new Map(),
    categories: counts.get('category') ?? new Map(),
    due: counts.get('due') ?? new Map(),
    assigned: counts.get('assigned') ?? new Map(),
    flags: counts.get('flags') ?? new Map(),
    types: await typeFacetOptions(db, scope, others('types'), signal),
  }
}
