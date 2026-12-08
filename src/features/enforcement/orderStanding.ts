import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

export interface OrderStandingRow {
  state: string
  stateCategory: StateCategory
  issuedOn: string | null
}

export function orderIsDraft(row: Pick<OrderStandingRow, 'state'>): boolean {
  return row.state === PRE_FILING_STATE
}

function ended(category: StateCategory): boolean {
  return (TERMINAL_CATEGORIES as readonly string[]).includes(category)
}

export function orderIsLive(row: Pick<OrderStandingRow, 'stateCategory'>): boolean {
  return row.stateCategory !== 'intake' && !ended(row.stateCategory)
}

export function orderDiscarded(row: OrderStandingRow): boolean {
  return row.issuedOn === null && ended(row.stateCategory)
}
