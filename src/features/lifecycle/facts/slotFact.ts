import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CaseFactContext } from './caseFacts'

export type SlotFacts = readonly unknown[]

export function slotHolds(
  _ctx: CaseFactContext,
  _when: Extract<FactCondition, { fact: 'slot' }>,
): boolean {
  throw new AppError(ErrorIds.DB_INVARIANT, 'not built: slot')
}

export function slotFactsOf(
  _db: DbOrTx,
  _ref: CaseRef,
  _signal: AbortSignal,
): Promise<SlotFacts | undefined> {
  return Promise.resolve(undefined)
}
