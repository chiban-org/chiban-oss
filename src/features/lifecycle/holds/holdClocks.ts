import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clockAdjustments, clockPauses, clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { recordAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { type EndingEvents, endIfEventsEnd } from './clockEnds'
import { resumedDue } from './holdPause'

export async function openEpisodeStarts(
  tx: Tx,
  clockIds: readonly string[],
): Promise<Map<string, CivilDate>> {
  const starts = new Map<string, CivilDate>()
  if (clockIds.length === 0) return starts
  const rows = await tx
    .select({ clockId: clockPauses.clockId, pausedOn: clockPauses.pausedOn })
    .from(clockPauses)
    .where(and(inArray(clockPauses.clockId, [...clockIds]), isNull(clockPauses.resumedOn)))
  for (const row of rows) {
    const known = starts.get(row.clockId)
    const pausedOn = row.pausedOn as CivilDate
    if (known === undefined || compareCivil(pausedOn, known) === -1)
      starts.set(row.clockId, pausedOn)
  }
  return starts
}

export async function resumeClock(
  tx: Tx,
  clockId: string,
  why: { actor: AnyActor; reason: string; ending?: EndingEvents },
  signal: AbortSignal,
): Promise<void> {
  const { actor, reason } = why
  const [clock] = await tx.select().from(clocks).where(eq(clocks.id, clockId)).for('update')
  if (clock === undefined) return
  const unsettled = and(eq(clockPauses.clockId, clockId), eq(clockPauses.settled, false))
  const pauses = await tx.select().from(clockPauses).where(unsettled)
  if (pauses.some((p) => p.resumedOn === null)) return
  await tx.update(clockPauses).set({ settled: true }).where(unsettled)
  if (clock.status !== 'stopped') return
  const waivers = await tx
    .select({ id: clockAdjustments.id })
    .from(clockAdjustments)
    .where(and(eq(clockAdjustments.clockId, clockId), eq(clockAdjustments.kind, 'waiver')))
  if (waivers.length > 0) return
  if (why.ending !== undefined && (await endIfEventsEnd(tx, clock, why.ending, signal))) return
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind === 'clock' && !adjustmentAllowed(rule, 'tolling')) {
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: 'clock.tolling_refused',
        entityType: 'clock',
        entityId: clockId,
        after: { ruleKey: clock.ruleKey, reason },
      },
      signal,
    )
    return
  }
  if (clock.currentDue === null) {
    await tx.update(clocks).set({ status: 'running' }).where(eq(clocks.id, clockId))
    return
  }
  const { days, newDue } = resumedDue(
    clock.currentDue as CivilDate,
    pauses.map((p) => ({ pausedOn: p.pausedOn as CivilDate, resumedOn: p.resumedOn as CivilDate })),
  )
  await tx.update(clocks).set({ status: 'running' }).where(eq(clocks.id, clockId))
  if (days === 0) return
  await recordAdjustment(
    tx,
    actor,
    { ...clock, status: 'running' },
    { kind: 'tolling', days, newDue, reason },
    signal,
  )
}
