import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { releaseHoldsOnEvents } from '@/features/lifecycle/holds/holdKindRules'
import { deliverAfterEvents } from '@/features/lifecycle/links/memberDelivery'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { applyVestingEvents } from '@/features/vesting/vestingEvents'

export async function afterCaseEvents(
  tx: Tx,
  ref: CaseRef,
  events: readonly CaseEventRow[],
  entered: StateCategory | null,
  signal: AbortSignal,
  now: Date,
): Promise<void> {
  await releaseHoldsOnEvents(tx, ref, events, entered, signal, now)
  await deliverAfterEvents(tx, ref, events, entered, signal, now)
  await applyVestingEvents(tx, ref, events, entered, signal, now)
}
