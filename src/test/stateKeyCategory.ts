import { AppError, ErrorIds } from '@/constants/errorIds'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

const CATEGORY_OF_STATE_KEY: Readonly<Record<string, StateCategory>> = {
  draft: 'intake',
  submitted: 'intake',
  under_review: 'open',
  decided: 'decided',
  issued: 'active',
  suspended: 'active',
  closed: 'closed_approved',
  denied: 'closed_denied',
  withdrawn: 'closed_other',
  expired: 'closed_other',
}

export function categoryOfStateKey(state: string): StateCategory {
  const category = CATEGORY_OF_STATE_KEY[state]
  if (category === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `unknown state ${state}`)
  return category
}
