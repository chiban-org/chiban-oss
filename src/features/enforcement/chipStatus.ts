import type { Status } from '@/features/design/tokens'
import { caseLifecycleOf, type LabelledRow, targetsOf } from '@/features/enforcement/caseStates'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface ChipRow extends LabelledRow {
  stateCategory: StateCategory
}

const CHIP_OF_CATEGORY: Partial<Record<StateCategory, Status>> = {
  active: 'overdue',
  decided: 'passed',
}

export function caseChipStatus(row: ChipRow): Status {
  const byCategory = CHIP_OF_CATEGORY[row.stateCategory]
  if (byCategory !== undefined) return byCategory
  if (row.stateCategory !== 'open') return 'neutral'
  return targetsOf(caseLifecycleOf(row), ['find_violation']).includes(row.state)
    ? 'failed'
    : 'neutral'
}
