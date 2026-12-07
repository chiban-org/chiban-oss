import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { caseHolds, clockAdjustments, clockPauses, clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { recordAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { resumedDue } from './holdPause'

export type HoldRow = typeof caseHolds.$inferSelect

export type HoldSource = CaseRef | { kind: 'development_hold'; id: string }

function caseWhere(ref: CaseRef) {
  return and(eq(caseHolds.caseKind, ref.kind), eq(caseHolds.caseId, ref.id))
}

export async function activeHolds(db: DbOrTx, ref: CaseRef): Promise<HoldRow[]> {
  return await db
    .select()
    .from(caseHolds)
    .where(and(caseWhere(ref), isNull(caseHolds.releasedOn)))
    .orderBy(asc(caseHolds.createdAt), asc(caseHolds.id))
}

export async function heldClockRules(db: DbOrTx, ref: CaseRef): Promise<Set<string>> {
  const rows = await db
    .select({ ruleKey: clocks.ruleKey })
    .from(clockPauses)
    .innerJoin(clocks, eq(clocks.id, clockPauses.clockId))
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), isNull(clockPauses.resumedOn)),
    )
  return new Set(rows.map((r) => r.ruleKey))
}

function holdKindOf(kind: string) {
  return (loadPack().holdKinds ?? []).find((k) => k.key === kind) ?? null
}

async function openEpisodeStarts(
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

export async function placeHold(
  tx: Tx,
  input: {
    case: CaseRef
    holdKind: string
    source: HoldSource
    placedOn: CivilDate
    byTransitionId: string | null
  },
  signal: AbortSignal,
): Promise<Result<{ holdId: string }, 'hold_exists' | 'hold_condition_unmet'>> {
  signal.throwIfAborted()
  const same = await tx
    .select({ id: caseHolds.id })
    .from(caseHolds)
    .where(
      and(
        caseWhere(input.case),
        eq(caseHolds.holdKind, input.holdKind),
        eq(caseHolds.sourceKind, input.source.kind),
        eq(caseHolds.sourceId, input.source.id),
        isNull(caseHolds.releasedOn),
      ),
    )
  if (same.length > 0) return err('hold_exists')
  const [created] = await tx
    .insert(caseHolds)
    .values({
      caseKind: input.case.kind,
      caseId: input.case.id,
      holdKind: input.holdKind,
      sourceKind: input.source.kind,
      sourceId: input.source.id,
      placedOn: input.placedOn,
      placedByTransitionId: input.byTransitionId,
    })
    .returning({ id: caseHolds.id })
  const holdId = created?.id ?? ''
  const pauses = new Set(holdKindOf(input.holdKind)?.pausesClocks ?? [])
  const rows = (await clocksForCase(tx, input.case)).filter((c) => pauses.has(c.ruleKey))
  const episodeStarts = await openEpisodeStarts(
    tx,
    rows.map((c) => c.id),
  )
  for (const clock of rows) {
    const running = clock.status === 'running' || clock.status === 'overdue'
    const episodeStart = episodeStarts.get(clock.id)
    if (!running && episodeStart === undefined) continue
    if (running) await tx.update(clocks).set({ status: 'stopped' }).where(eq(clocks.id, clock.id))
    const pausedOn =
      episodeStart !== undefined && compareCivil(episodeStart, input.placedOn) === -1
        ? episodeStart
        : input.placedOn
    await tx.insert(clockPauses).values({ clockId: clock.id, holdId, pausedOn })
  }
  return ok({ holdId })
}

export async function pauseStartedClock(
  tx: Tx,
  ref: CaseRef,
  clock: { id: string; ruleKey: string; startDate: CivilDate },
): Promise<boolean> {
  const holds = (await activeHolds(tx, ref)).filter((h) =>
    holdKindOf(h.holdKind)?.pausesClocks?.includes(clock.ruleKey),
  )
  if (holds.length === 0) return false
  await tx.update(clocks).set({ status: 'stopped' }).where(eq(clocks.id, clock.id))
  const pausedOn = holds
    .map((h) => h.placedOn as CivilDate)
    .map((placed) => (compareCivil(placed, clock.startDate) === 1 ? placed : clock.startDate))
    .reduce((earliest, d) => (compareCivil(d, earliest) === -1 ? d : earliest))
  for (const hold of holds) {
    await tx.insert(clockPauses).values({ clockId: clock.id, holdId: hold.id, pausedOn })
  }
  return true
}

async function resumeClock(
  tx: Tx,
  actor: AnyActor,
  clockId: string,
  reason: string,
  signal: AbortSignal,
): Promise<void> {
  const [clock] = await tx.select().from(clocks).where(eq(clocks.id, clockId)).for('update')
  if (clock === undefined || clock.status !== 'stopped') return
  const waivers = await tx
    .select({ id: clockAdjustments.id })
    .from(clockAdjustments)
    .where(and(eq(clockAdjustments.clockId, clockId), eq(clockAdjustments.kind, 'waiver')))
  if (waivers.length > 0) return
  const pauses = await tx.select().from(clockPauses).where(eq(clockPauses.clockId, clockId))
  if (pauses.some((p) => p.resumedOn === null)) return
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

export async function releaseHold(
  tx: Tx,
  input: { holdId: string; releasedOn: CivilDate; byTransitionId: string | null },
  actor: AnyActor,
  signal: AbortSignal,
): Promise<Result<void, 'not_active'>> {
  signal.throwIfAborted()
  const [hold] = await tx
    .select()
    .from(caseHolds)
    .where(eq(caseHolds.id, input.holdId))
    .for('update')
  if (hold === undefined || hold.releasedOn !== null) return err('not_active')
  await tx
    .update(caseHolds)
    .set({ releasedOn: input.releasedOn, releasedByTransitionId: input.byTransitionId })
    .where(eq(caseHolds.id, input.holdId))
  const open = await tx
    .select()
    .from(clockPauses)
    .where(and(eq(clockPauses.holdId, input.holdId), isNull(clockPauses.resumedOn)))
  await tx
    .update(clockPauses)
    .set({ resumedOn: input.releasedOn })
    .where(and(eq(clockPauses.holdId, input.holdId), isNull(clockPauses.resumedOn)))
  const label = holdKindOf(hold.holdKind)?.label ?? hold.holdKind
  for (const clockId of new Set(open.map((p) => p.clockId))) {
    await resumeClock(tx, actor, clockId, label, signal)
  }
  return ok(undefined)
}

export async function findActiveHold(
  db: DbOrTx,
  input: { case: CaseRef; holdKind: string; source: CaseRef },
): Promise<HoldRow | null> {
  const [row] = await db
    .select()
    .from(caseHolds)
    .where(
      and(
        caseWhere(input.case),
        eq(caseHolds.holdKind, input.holdKind),
        eq(caseHolds.sourceKind, input.source.kind),
        eq(caseHolds.sourceId, input.source.id),
        isNull(caseHolds.releasedOn),
      ),
    )
  return row ?? null
}

export async function holdFactsOf(db: DbOrTx, ref: CaseRef): Promise<{ kind: string }[]> {
  return (await activeHolds(db, ref)).map((h) => ({ kind: h.holdKind }))
}
