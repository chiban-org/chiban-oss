import type { VocabularyFacts } from '@/features/lifecycle/vocabulary'
import type { LinkShape } from '@/features/packs/schema/linkKindFields'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { OrderedFacts } from './orderedFact'
import type { ParcelAreaFacts } from './parcelAreaFact'
import type { SlotFacts } from './slotFact'
import type { FactContext, FactLink } from './types'
import type { VestingFacts } from './vestingFact'

export interface CaseFactLink extends FactLink {
  shape?: LinkShape
  otherNumber?: string | null
  otherFacts?: CaseFactContext
}

export interface CaseFactContext extends FactContext {
  links: readonly CaseFactLink[]
  bound?: readonly string[]
  category?: StateCategory | null
  slots?: SlotFacts
  area?: ParcelAreaFacts
  vesting?: VestingFacts
  ordered?: OrderedFacts
  vocabulary?: VocabularyFacts
}
