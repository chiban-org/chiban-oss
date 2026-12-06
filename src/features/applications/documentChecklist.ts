import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { DocumentItem, DocumentStage } from '@/features/applications/documentItemSchema'
import { type ConditionValues, evaluateCondition } from '@/features/forms/condition'
import { CORE_TO_CATEGORY_ENTRY } from '@/features/gates/categoryEntry'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export type ItemStatus =
  | 'provided'
  | 'accepted'
  | 'waiver_requested'
  | 'not_needed'
  | 'optional'
  | 'missing'

export interface ItemRecord {
  documentIds: readonly string[]
  waiverRequested: boolean
  accepted: boolean
}

const NO_RECORD: ItemRecord = { documentIds: [], waiverRequested: false, accepted: false }

export function itemApplies(item: DocumentItem, values: ConditionValues): boolean {
  return item.requiredIf === undefined || evaluateCondition(item.requiredIf, values)
}

export function itemStatus(
  item: DocumentItem,
  values: ConditionValues,
  record: ItemRecord = NO_RECORD,
): ItemStatus {
  if (record.documentIds.length > 0) return 'provided'
  if (record.accepted) return 'accepted'
  if (record.waiverRequested && item.waivable) return 'waiver_requested'
  if (!itemApplies(item, values)) return 'not_needed'
  return item.optional === true ? 'optional' : 'missing'
}

export function unmetItems(
  items: readonly DocumentItem[],
  stages: readonly DocumentStage[],
  values: ConditionValues,
  records: ReadonlyMap<string, ItemRecord> = new Map(),
): DocumentItem[] {
  return items.filter(
    (item) =>
      stages.includes(item.stage) && itemStatus(item, values, records.get(item.key)) === 'missing',
  )
}

type ClosesOn = ApplicationTypeBody['workflow']['closesOn']

export function gatedStages(to: StateCategory, closesOn: ClosesOn): DocumentStage[] {
  if (to === 'intake') return ['to_file']
  if (to === 'decided') return ['before_decision']
  if (to === 'active') return ['before_decision', 'before_issue']
  if (to === 'closed_approved' && closesOn === 'certificate_of_occupancy') return ['before_co']
  return []
}

const ENTRY_CATEGORIES: ReadonlyMap<string, StateCategory> = new Map(
  Object.entries(CORE_TO_CATEGORY_ENTRY),
)

export function gatedStagesForCore(to: string, closesOn: ClosesOn): DocumentStage[] {
  const category = ENTRY_CATEGORIES.get(to)
  return category === undefined ? [] : gatedStages(category, closesOn)
}

const OPEN_CATEGORIES: ReadonlyMap<DocumentStage, readonly StateCategory[]> = new Map([
  ['to_file', ['intake']],
  ['before_decision', ['intake', 'open']],
  ['before_issue', ['intake', 'open', 'decided']],
  ['before_co', ['intake', 'open', 'decided', 'active']],
])

export interface StageAt {
  category: StateCategory
  suspended: boolean
}

export function stageOpenFor(stage: DocumentStage, at: StageAt): boolean {
  return !at.suspended && (OPEN_CATEGORIES.get(stage)?.includes(at.category) ?? false)
}

export function missingNames(items: readonly DocumentItem[]): string {
  return items.map((i) => i.label.replace(/\.+$/, '')).join('; ')
}
