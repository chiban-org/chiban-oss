import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CaseFactContext } from './caseFacts'

export type OrderedFacts = readonly unknown[]

export function orderedHolds(
  _ctx: CaseFactContext,
  _when: Extract<FactCondition, { fact: 'ordered' }>,
): boolean {
  throw new AppError(ErrorIds.DB_INVARIANT, 'not built: ordered')
}

export function orderedFactsOf(
  _db: DbOrTx,
  _ref: CaseRef,
  _signal: AbortSignal,
): Promise<OrderedFacts | undefined> {
  return Promise.resolve(undefined)
}
