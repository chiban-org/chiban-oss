import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CaseFactContext } from './caseFacts'

export type VestingFacts = readonly unknown[]

export function vestingHolds(
  _ctx: CaseFactContext,
  _when: Extract<FactCondition, { fact: 'vesting' }>,
): boolean {
  throw new AppError(ErrorIds.DB_INVARIANT, 'not built: vesting')
}

export function vestingFactsOf(
  _db: DbOrTx,
  _ref: CaseRef,
  _signal: AbortSignal,
): Promise<VestingFacts | undefined> {
  return Promise.resolve(undefined)
}
