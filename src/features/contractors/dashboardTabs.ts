import { firstParam, type TableParams } from '@/features/dataTable/params'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export const CONTRACTOR_TABS = ['all', 'review', 'issued', 'closed'] as const
export type ContractorTab = (typeof CONTRACTOR_TABS)[number]

export const TAB_PARAM = 'status'
export const SEARCH_PARAM = 'q'
export const SEARCH_MAX = 100

export const TAB_LABELS: ReadonlyMap<ContractorTab, string> = new Map([
  ['all', 'All'],
  ['review', 'In review'],
  ['issued', 'Issued'],
  ['closed', 'Closed'],
])

export const TAB_CATEGORIES: Readonly<
  Record<Exclude<ContractorTab, 'all'>, readonly StateCategory[]>
> = {
  review: ['intake', 'open', 'decided'],
  issued: ['active'],
  closed: ['closed_approved', 'closed_denied', 'closed_other'],
}

export const OPEN_CATEGORIES: readonly StateCategory[] = [
  ...TAB_CATEGORIES.review,
  ...TAB_CATEGORIES.issued,
]

const DRAFT = 'draft'

export function tabOfCase(
  state: string,
  category: StateCategory,
): Exclude<ContractorTab, 'all'> | null {
  if (state === DRAFT) return null
  if (TAB_CATEGORIES.review.includes(category)) return 'review'
  if (TAB_CATEGORIES.issued.includes(category)) return 'issued'
  return 'closed'
}

export function readTab(params: TableParams): ContractorTab {
  const raw = firstParam(params, TAB_PARAM)
  return CONTRACTOR_TABS.find((tab) => tab === raw) ?? 'all'
}

export function readSearch(params: TableParams): string {
  return (firstParam(params, SEARCH_PARAM) ?? '').trim().slice(0, SEARCH_MAX)
}

export type TabCounts = Record<ContractorTab, number>
