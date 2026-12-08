import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import { eventsForClock } from '@/features/lifecycle/runner/clockChange'
import { satisfiedOn } from '@/features/lifecycle/runner/satisfiers'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'

type ClockRow = typeof clocks.$inferSelect

export interface EndingEvents {
  case: CaseRef
  events: readonly FactEvent[]
}

function cancelledBy(
  rule: ClockRule,
  events: readonly FactEvent[],
): { event: FactEvent; onlyWhen: Parameters<typeof evaluateCondition>[1] | null } | null {
  const by = rule.cancelledBy
  if (by === undefined) return null
  const key = typeof by === 'string' ? by : by.event
  const event = events.find((e) => e.key === key)
  if (event === undefined) return null
  return { event, onlyWhen: typeof by === 'string' ? null : by.onlyWhen }
}

export async function endIfEventsEnd(
  tx: Tx,
  clock: ClockRow,
  ending: EndingEvents,
  signal: AbortSignal,
): Promise<boolean> {
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock') return false
  const ctx = await loadFactContext(tx, ending.case, signal)
  const cancel = cancelledBy(rule, ending.events)
  const cancels =
    cancel !== null &&
    (cancel.onlyWhen === null ||
      evaluateCondition({ ...ctx, moveOn: cancel.event.effectiveOn }, cancel.onlyWhen))
  if (cancels) {
    await tx
      .update(clocks)
      .set({ status: 'superseded', supersededReason: 'cancelled_by_event' })
      .where(eq(clocks.id, clock.id))
    return true
  }
  const metOn = satisfiedOn(
    rule.satisfiedBy,
    eventsForClock(clock, ctx.events),
    clock.startedByEventSeq,
  )
  if (metOn === null) return false
  await tx.update(clocks).set({ status: 'met', metOn }).where(eq(clocks.id, clock.id))
  return true
}
