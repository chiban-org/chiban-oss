import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clockAdjustments, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { requireDue } from '@/features/clocks/clockDue'
import { clockApplicationId, clocksOfApplication } from '@/features/clocks/clockOwner'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { replacementStart } from '@/features/clocks/replacementStart'
import { createClock } from '@/features/clocks/startClocks'
import { rewriteReceiptNoticeItems } from '@/features/officeClosures/moveNoticeItems'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { clockFactConditions } from '@/features/packs/schema/clockFacts'
import { addDays, type CivilDate, daysBetween } from '@/types/civilDate'

export const DETERMINATION_RECORDED = 'determination_recorded'

type ClockRow = typeof clocks.$inferSelect

export async function recomputeClockLength(
  tx: Tx,
  running: ClockRow,
  supersededReason: string,
  signal: AbortSignal,
): Promise<{ from: CivilDate; to: CivilDate } | null> {
  const app = await loadApplicationContext(tx, clockApplicationId(running), signal)
  if (app === null) return null
  const rule = ruleByKey(loadPack(), running.ruleKey, running.ruleVersion)
  if (rule.kind !== 'clock') return null
  const facts = await factsWithDeterminations(tx, clockApplicationId(running), app.facts)
  const freshId = await createClock(
    tx,
    {
      owner: { kind: 'application', id: clockApplicationId(running) },
      rule,
      facts,
      event: running.startEvent,
      onDate: running.startDate as CivilDate,
      pack: loadPack(),
      ...(await replacementStart(tx, running, signal)),
    },
    signal,
  )
  const [fresh] = await tx.select().from(clocks).where(eq(clocks.id, freshId))
  if (
    fresh === undefined ||
    fresh.computedDue === null ||
    running.computedDue === null ||
    fresh.computedDue === running.computedDue
  ) {
    await tx.delete(clocks).where(eq(clocks.id, freshId))
    return null
  }
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededBy: freshId, supersededReason })
    .where(eq(clocks.id, running.id))
  if (running.currentDue !== running.computedDue) {
    await tx
      .update(clockAdjustments)
      .set({ clockId: freshId })
      .where(eq(clockAdjustments.clockId, running.id))
    const shift = daysBetween(running.computedDue as CivilDate, fresh.computedDue as CivilDate)
    await tx
      .update(clocks)
      .set({ currentDue: addDays(requireDue(running), shift) })
      .where(eq(clocks.id, freshId))
  }
  return { from: running.computedDue as CivilDate, to: fresh.computedDue as CivilDate }
}

function namesDetermination(clock: ClockRow, determinationKey: string): boolean {
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  return (
    rule.kind === 'clock' &&
    clockFactConditions(rule).some((c) => c.fact === 'determination' && c.key === determinationKey)
  )
}

export async function recomputeDeterminationClocks(
  tx: Tx,
  actor: AnyActor,
  applicationId: string,
  recorded: { determinationKey: string; answer: string },
  signal: AbortSignal,
): Promise<void> {
  const open = await tx
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), inArray(clocks.status, ['running', 'overdue'])))
    .for('update')
  for (const clock of open.filter((c) => namesDetermination(c, recorded.determinationKey))) {
    const moved = await recomputeClockLength(tx, clock, DETERMINATION_RECORDED, signal)
    if (moved !== null) {
      await rewriteReceiptNoticeItems(
        tx,
        actor,
        {
          applicationId,
          leadRuleKey: clock.ruleKey,
          ...moved,
          keepProved: true,
          determinationAnswer: recorded,
        },
        signal,
      )
    }
  }
}
