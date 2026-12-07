import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { carryLandRecords } from './landRecords'

export async function pinVestingAtFiling(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  _signal: AbortSignal,
): Promise<void> {
  await carryLandRecords(tx, ref, on)
}
