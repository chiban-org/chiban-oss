import type { LinkShape } from '@/features/packs/schema/linkKindFields'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { FactContext, FactLink } from './types'

export interface CaseFactLink extends FactLink {
  shape?: LinkShape
  otherNumber?: string | null
  otherFacts?: CaseFactContext
}

export interface CaseFactContext extends FactContext {
  links: readonly CaseFactLink[]
  bound?: readonly string[]
  category?: StateCategory | null
}
