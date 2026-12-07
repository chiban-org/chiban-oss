import type { FactCondition } from '@/features/packs/schema/factConditions'
import { boundHolds } from './boundFact'
import type { CaseFactContext } from './caseFacts'
import { categoryHolds } from './categoryFact'
import { orderedHolds } from './orderedFact'
import { parcelAreaHolds } from './parcelAreaFact'
import { slotHolds } from './slotFact'
import { vestingHolds } from './vestingFact'

const CASE_FACTS = ['bound', 'slot', 'parcelArea', 'vesting', 'ordered', 'category'] as const
type CaseFact = Extract<FactCondition, { fact: (typeof CASE_FACTS)[number] }>

export function isCaseFact(when: FactCondition): when is CaseFact {
  return (CASE_FACTS as readonly string[]).includes(when.fact)
}

export function caseFactHolds(ctx: CaseFactContext, when: CaseFact): boolean {
  if (when.fact === 'bound') return boundHolds(ctx, when)
  if (when.fact === 'slot') return slotHolds(ctx, when)
  if (when.fact === 'parcelArea') return parcelAreaHolds(ctx, when)
  if (when.fact === 'vesting') return vestingHolds(ctx, when)
  if (when.fact === 'ordered') return orderedHolds(ctx, when)
  return categoryHolds(ctx, when)
}
