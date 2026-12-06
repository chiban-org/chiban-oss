import { firstParam, type TableParams } from '@/features/dataTable/params'
import { STATE_CATEGORIES, type StateCategory } from '@/features/packs/schema/stateCategories'

export const QUEUE_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'decided',
  'issued',
  'closed',
  'denied',
  'withdrawn',
  'expired',
  'suspended',
] as const
export type QueueStatus = (typeof QUEUE_STATUSES)[number]

export function isQueueStatus(value: string | undefined): value is QueueStatus {
  return QUEUE_STATUSES.some((status) => status === value)
}

const STATUS_CATEGORY: ReadonlyMap<QueueStatus, StateCategory> = new Map<
  QueueStatus,
  StateCategory
>([
  ['draft', 'intake'],
  ['submitted', 'intake'],
  ['under_review', 'open'],
  ['decided', 'decided'],
  ['issued', 'active'],
  ['suspended', 'active'],
  ['closed', 'closed_approved'],
  ['denied', 'closed_denied'],
  ['withdrawn', 'closed_other'],
  ['expired', 'closed_other'],
])

export const categoryOfStatus = (status: QueueStatus): StateCategory =>
  STATUS_CATEGORY.get(status) ?? 'intake'

export const NEEDS_ACTION_STATES: readonly QueueStatus[] = ['submitted', 'under_review']

export const NEEDS_ACTION_CATEGORIES: readonly StateCategory[] = ['intake', 'open']

export const STATUS_TAB_PARAM = 'stage'

export const STATUS_TABS = ['action', 'open', 'issued', 'finished', 'all'] as const
export type StatusTab = (typeof STATUS_TABS)[number]

export const DEFAULT_STATUS_TAB: StatusTab = 'action'

export const STATUS_TAB_LABELS: ReadonlyMap<StatusTab, string> = new Map([
  ['action', 'Needs action'],
  ['open', 'Open'],
  ['issued', 'Issued or suspended'],
  ['finished', 'Closed, denied, withdrawn or expired'],
  ['all', 'All'],
])

export const STATUS_TAB_GROUPS: ReadonlyMap<StatusTab, readonly QueueStatus[]> = new Map<
  StatusTab,
  readonly QueueStatus[]
>([
  ['open', ['draft', 'submitted', 'under_review', 'decided']],
  ['issued', ['issued', 'suspended']],
  ['finished', ['closed', 'denied', 'withdrawn', 'expired']],
  ['all', QUEUE_STATUSES],
])

export function statesForTab(tab: StatusTab): QueueStatus[] | undefined {
  const states = STATUS_TAB_GROUPS.get(tab)
  return states === undefined ? undefined : [...states]
}

export function categoriesMatching(states: readonly QueueStatus[]): StateCategory[] {
  const wanted = new Set(states.map(categoryOfStatus))
  return STATE_CATEGORIES.filter((category) => wanted.has(category))
}

function asTab(value: string | undefined): StatusTab | undefined {
  return STATUS_TABS.find((tab) => tab === value)
}

export function readStatusTab(params: TableParams): StatusTab {
  return asTab(firstParam(params, STATUS_TAB_PARAM)) ?? DEFAULT_STATUS_TAB
}

export function tabForState(state: string | undefined): StatusTab {
  if (state === 'all') return 'all'
  const holder = [...STATUS_TAB_GROUPS].find(
    ([tab, states]) => tab !== 'all' && states.some((s) => s === state),
  )
  return holder?.[0] ?? DEFAULT_STATUS_TAB
}
