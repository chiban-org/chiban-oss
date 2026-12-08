import {
  type RawSearchParams,
  readTableParams,
  type TableParams,
} from '@/features/dataTable/params'
import { filterValues, singleValue, whenAny } from '@/features/dataTable/quickFilters'
import { parseSort, type SortConfig, type SortState } from '@/features/dataTable/sort'
import { acknowledgementEnabled } from '@/features/packs/vocabulary'
import { DUE_FILTERS, type DueFilter } from '@/features/queue/queueParams'
import { recordsLifecycleOf } from '@/features/rtk/recordsMove'

export const REQUESTS_PATH = '/staff/records/requests'

export type RequestSortKey = 'number' | 'asked' | 'received' | 'status' | 'due'

export const REQUEST_SORT: SortConfig<RequestSortKey> = {
  defaultKey: 'due',
  columns: { number: 'asc', asked: 'asc', received: 'desc', status: 'asc', due: 'asc' },
}

export const REQUEST_FILTER_PARAMS = ['status', 'due'] as const

export const ACKNOWLEDGED_FILTER = 'acknowledged'

export type RequestStatusFilter = string

export function requestStatusFilters(): RequestStatusFilter[] {
  const lifecycle = recordsLifecycleOf()
  const later = lifecycle.states.map((s) => s.key).filter((key) => key !== lifecycle.initial)
  return acknowledgementEnabled()
    ? [lifecycle.initial, ACKNOWLEDGED_FILTER, ...later]
    : [lifecycle.initial, ...later]
}

export interface RequestListFilters {
  statuses?: RequestStatusFilter[]
  due?: DueFilter[]
}

export interface RequestsView {
  params: TableParams
  sort: SortState<RequestSortKey>
  filters: RequestListFilters
}

export function readRequestsView(raw: RawSearchParams): RequestsView {
  const params = readTableParams(raw)
  return {
    params,
    sort: parseSort(REQUEST_SORT, params),
    filters: {
      ...whenAny('statuses', filterValues(params, 'status', requestStatusFilters())),
      ...whenAny('due', singleValue(params, 'due', DUE_FILTERS)),
    },
  }
}
