import type { MoveTarget } from '@/features/lifecycle/kinds/targetPurpose'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export type SeedTarget = MoveTarget | 'submitted'

const ENTERED_CATEGORY: Readonly<Partial<Record<SeedTarget, StateCategory>>> = {
  submitted: 'intake',
  under_review: 'open',
  decided: 'decided',
  issued: 'active',
  closed: 'closed_approved',
}

export function categoryEnteredBy(to: SeedTarget): StateCategory | null {
  return ENTERED_CATEGORY[to] ?? null
}
