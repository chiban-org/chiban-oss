import type { FactCondition } from '@/features/packs/schema'

type CaseFact = Extract<
  FactCondition,
  { fact: 'bound' | 'slot' | 'parcelArea' | 'vesting' | 'ordered' | 'category' }
>

export function caseFactText(fact: CaseFact): string {
  if (fact.fact === 'bound') return `the case is bound by ${fact.rule}`
  if (fact.fact === 'slot') return `${fact.slot} is bound`
  if (fact.fact === 'parcelArea') return `the parcel is in ${fact.in.join(' or ')}`
  if (fact.fact === 'vesting') return `${fact.kind} vesting is ${fact.status}`
  if (fact.fact === 'ordered')
    return `the reviews ordered before this one under ${fact.slot} are decided`
  return `the case is ${fact.in.join(' or ')}`
}
