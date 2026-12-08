import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { eventsForClock, reportClockChange } from '@/features/lifecycle/runner/clockChange'
import { clockRuleOf, openClocks } from '@/features/lifecycle/runner/clockPasses'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { Pack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { restartsOn } from './restartRule'

function restartedBy(pack: Pack, clock: ClockRow, event: CaseEventRow): boolean {
  const rule = clockRuleOf(pack, clock)
  if (rule === null || !restartsOn(rule, event.key)) return false
  if (eventsForClock(clock, [event]).length === 0) return false
  if (event.seq <= (clock.startedByEventSeq ?? 0)) return false
  return compareCivil(event.effectiveOn, clock.startDate as CivilDate) >= 0
}

export async function supersedeRestarted(
  tx: Tx,
  scope: { ref: CaseRef; pack: Pack },
  event: CaseEventRow,
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  const restarted = new Set<string>()
  for (const clock of await openClocks(tx, scope.ref)) {
    if (!restartedBy(scope.pack, clock, event)) continue
    await tx
      .update(clocks)
      .set({ status: 'superseded', supersededReason: 'restarted' })
      .where(eq(clocks.id, clock.id))
    await reportClockChange(tx, { clock, to: 'superseded', on: event.effectiveOn }, signal)
    restarted.add(clock.ruleKey)
  }
  return restarted
}
