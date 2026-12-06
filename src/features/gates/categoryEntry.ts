import type { CoreState } from '@/features/applications/states'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export const CORE_TO_CATEGORY_ENTRY: Readonly<
  Record<'submitted' | 'under_review' | 'decided' | 'issued' | 'closed', StateCategory>
> = {
  submitted: 'intake',
  under_review: 'open',
  decided: 'decided',
  issued: 'active',
  closed: 'closed_approved',
}

export function entryCategoryOf(to: CoreState): StateCategory | null {
  return Object.hasOwn(CORE_TO_CATEGORY_ENTRY, to)
    ? CORE_TO_CATEGORY_ENTRY[to as keyof typeof CORE_TO_CATEGORY_ENTRY]
    : null
}
