import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CaseFactContext } from './caseFacts'

export type ParcelAreaFacts = readonly unknown[]

export function parcelAreaHolds(
  _ctx: CaseFactContext,
  _when: Extract<FactCondition, { fact: 'parcelArea' }>,
): boolean {
  throw new AppError(ErrorIds.DB_INVARIANT, 'not built: parcelArea')
}

export function parcelAreaFactsOf(
  _db: DbOrTx,
  _ref: CaseRef,
  _signal: AbortSignal,
): Promise<ParcelAreaFacts | undefined> {
  return Promise.resolve(undefined)
}
