import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'

export function pinVestingAtFiling(
  _tx: Tx,
  _ref: CaseRef,
  _on: CivilDate,
  _signal: AbortSignal,
): Promise<void> {
  return Promise.resolve()
}
