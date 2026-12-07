import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { boundRulesOf } from './boundFact'
import type { CaseFactContext } from './caseFacts'
import { categoryOf } from './categoryFact'
import { orderedFactsOf } from './orderedFact'
import { parcelAreaFactsOf } from './parcelAreaFact'
import { slotFactsOf } from './slotFact'
import { vestingFactsOf } from './vestingFact'

export type PhaseFourFacts = Pick<
  CaseFactContext,
  'bound' | 'category' | 'slots' | 'area' | 'vesting' | 'ordered'
>

function present<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

export async function phaseFourFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<PhaseFourFacts> {
  return {
    bound: await boundRulesOf(db, ref, signal),
    category: await categoryOf(db, ref),
    ...present('slots', await slotFactsOf(db, ref, signal)),
    ...present('area', await parcelAreaFactsOf(db, ref, signal)),
    ...present('vesting', await vestingFactsOf(db, ref, signal)),
    ...present('ordered', await orderedFactsOf(db, ref, signal)),
  }
}
