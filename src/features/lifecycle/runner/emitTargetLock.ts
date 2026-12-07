import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'

export async function lockEmitTarget(tx: Tx, target: CaseRef): Promise<CaseRow | null> {
  await lockVestingPartners(tx, target)
  return await lockCaseRow(tx, target)
}
