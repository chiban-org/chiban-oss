import type { Status } from '@/features/design/tokens'
import { purposesOffered } from '@/features/enforcement/caseLifecycle'
import { caseIsLive } from '@/features/enforcement/caseStates'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { OpenGroup } from './openGroups'

export interface CaseGroupRow {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

export function caseOpenGroup(row: CaseGroupRow): OpenGroup | null {
  return caseIsLive(row.stateCategory) ? 'case' : null
}

export function caseChip(row: CaseGroupRow): Status {
  return purposesOffered(row).includes('resolve') ? 'failed' : 'neutral'
}
