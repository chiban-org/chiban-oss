import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface OrderStandingRow {
  state: string
  stateCategory: StateCategory
  issuedOn: string | null
}

const LIVE_ORDER_CATEGORIES: readonly StateCategory[] = ['active', 'decided']

export function orderIsDraft(row: Pick<OrderStandingRow, 'state'>): boolean {
  return row.state === PRE_FILING_STATE
}

export function orderIsLive(row: Pick<OrderStandingRow, 'stateCategory'>): boolean {
  return LIVE_ORDER_CATEGORIES.includes(row.stateCategory)
}

export function orderDiscarded(row: OrderStandingRow): boolean {
  return (
    row.issuedOn === null && (TERMINAL_CATEGORIES as readonly string[]).includes(row.stateCategory)
  )
}
