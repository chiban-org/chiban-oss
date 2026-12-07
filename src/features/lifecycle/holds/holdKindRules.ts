import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export function releaseHoldsOnEvents(
  _tx: Tx,
  _ref: CaseRef,
  _events: readonly CaseEventRow[],
  _entered: StateCategory | null,
  _signal: AbortSignal,
  _now: Date,
): Promise<void> {
  return Promise.resolve()
}
