import type { Tx } from '@/db/client'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { afterCaseEvents } from '@/features/lifecycle/runner/afterEvents'
import { runClockStep } from '@/features/lifecycle/runner/clockStep'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'

export async function emitCaseEvent(
  tx: Tx,
  ref: CaseRef,
  key: string,
  effectiveOn: CivilDate,
  signal: AbortSignal,
  options: { decisionFacts?: DecisionFacts; now?: Date; payload?: Record<string, unknown> } = {},
): Promise<{ seq: number }> {
  await lockClosuresShared(tx)
  await lockVestingPartners(tx, ref)
  const row = await lockCaseRow(tx, ref)
  const now = options.now ?? new Date()
  const [event] = await appendCaseEvents(
    tx,
    ref,
    [{ key, effectiveOn, source: 'reserved', sourceId: null, payload: options.payload }],
    now,
  )
  if (row !== null && row.lifecycleKey !== null && row.lifecycleVersion !== null && event) {
    await runClockStep(
      tx,
      {
        ref,
        lifecycle: pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
        emitted: [event],
        entered: null,
        decisionFacts: options.decisionFacts ?? {},
        now,
      },
      signal,
    )
    await afterCaseEvents(tx, ref, [event], null, signal, now)
  }
  return { seq: event?.seq ?? 0 }
}
