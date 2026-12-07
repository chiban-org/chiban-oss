import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'

export function refreshDisclosure(
  _tx: Tx,
  _ref: CaseRef,
  _onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  return Promise.resolve()
}

export function refreshDisclosuresForDay(
  _tx: Tx,
  _today: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  return Promise.resolve()
}
