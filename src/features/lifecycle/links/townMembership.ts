import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { reachLaterCase } from '@/features/townCases/reachLater'
import type { CivilDate } from '@/types/civilDate'

export async function linkToTownCases(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await reachLaterCase(tx, ref, on, signal)
}
