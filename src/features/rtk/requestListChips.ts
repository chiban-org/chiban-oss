import type { TableParams } from '@/features/dataTable/params'
import { type ChipGroupView, chipGroups, labeledOptions } from '@/features/dataTable/quickFilters'
import { DUE_LABELS } from '@/features/queue/queueParams'
import { recordsLifecycleOf } from '@/features/rtk/recordsMove'
import type { RtkRequestFacets } from '@/features/rtk/requestList'
import {
  ACKNOWLEDGED_FILTER,
  REQUESTS_PATH,
  requestStatusFilters,
} from '@/features/rtk/requestListParams'
import { ACKNOWLEDGED_LABEL } from '@/features/rtk/requestStatus'

function statusLabels(): ReadonlyMap<string, string> {
  const labels = new Map<string, string>([
    ...recordsLifecycleOf().states.map((s): [string, string] => [s.key, s.label]),
    [ACKNOWLEDGED_FILTER, ACKNOWLEDGED_LABEL],
  ])
  return new Map(requestStatusFilters().map((value) => [value, labels.get(value) ?? value]))
}

export function requestChipGroups(params: TableParams, facets: RtkRequestFacets): ChipGroupView[] {
  return chipGroups(REQUESTS_PATH, params, [
    {
      param: 'status',
      label: 'Status',
      options: labeledOptions(statusLabels(), facets.statuses),
    },
    {
      param: 'due',
      label: 'Deadline',
      single: true,
      options: labeledOptions(DUE_LABELS, facets.due),
    },
  ])
}
