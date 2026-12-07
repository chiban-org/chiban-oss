import { and, asc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { caseHolds, clockPauses, clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { HoldKind } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { EndingEvents } from './clockEnds'
import { openEpisodeStarts, resumeClock } from './holdClocks'
import { runHoldEffects } from './holdEffectRun'
import { HOLD_SYSTEM_ACTOR, holdKindOf, pausedRuleKeys } from './holdKindRules'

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

export type HoldEffectError = 'hold_effect_failed'

export interface PlaceHoldInput {
  case: CaseRef
  holdKind: string
  source: HoldSource
  placedOn: CivilDate
  byTransitionId: string | null
  actor?: AnyActor
}

async function requiresMet(
  tx: Tx,
  input: PlaceHoldInput,
  kind: HoldKind | null,
  signal: AbortSignal,
): Promise<boolean> {
  if (kind?.requires === undefined) return true
  const loaded = await loadFactContext(tx, input.case, signal)
  return evaluateCondition({ ...loaded, today: input.placedOn }, kind.requires)
}

async function pauseKindClocks(
  tx: Tx,
  input: PlaceHoldInput,
  scope: { holdId: string; rules: ReadonlySet<string> },
): Promise<void> {
  const rows = (await clocksForCase(tx, input.case)).filter((c) => scope.rules.has(c.ruleKey))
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
    await tx.insert(clockPauses).values({ clockId: clock.id, holdId: scope.holdId, pausedOn })
  }
}

type PlaceHoldError = 'hold_exists' | 'hold_condition_unmet' | HoldEffectError

export async function placeHold(
  tx: Tx,
  input: PlaceHoldInput,
  signal: AbortSignal,
): Promise<Result<{ holdId: string }, PlaceHoldError>> {
  return await transactionResult(tx, (sp) => placeIn(sp, input, signal))
}

async function placeIn(
  tx: Tx,
  input: PlaceHoldInput,
  signal: AbortSignal,
): Promise<Result<{ holdId: string }, PlaceHoldError>> {
  signal.throwIfAborted()
  const pack = loadPack()
  const kind = holdKindOf(pack, input.holdKind)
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
  if (!(await requiresMet(tx, input, kind, signal))) return err('hold_condition_unmet')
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
  await pauseKindClocks(tx, input, { holdId, rules: pausedRuleKeys(pack, kind) })
  const placed = await runHoldEffects(
    tx,
    {
      case: input.case,
      specs: kind?.onPlace ?? [],
      on: input.placedOn,
      actor: input.actor ?? HOLD_SYSTEM_ACTOR,
      transitionId: input.byTransitionId,
    },
    signal,
  )
  return placed ? ok({ holdId }) : err('hold_effect_failed')
}

export async function pauseStartedClock(
  tx: Tx,
  ref: CaseRef,
  clock: { id: string; ruleKey: string; startDate: CivilDate },
): Promise<boolean> {
  const pack = loadPack()
  const holds = (await activeHolds(tx, ref)).filter((h) =>
    pausedRuleKeys(pack, holdKindOf(pack, h.holdKind)).has(clock.ruleKey),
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

export interface ReleaseHoldInput {
  holdId: string
  releasedOn: CivilDate
  byTransitionId: string | null
  source?: string
  ending?: EndingEvents
}

export async function releaseHold(
  tx: Tx,
  input: ReleaseHoldInput,
  actor: AnyActor,
  signal: AbortSignal,
): Promise<Result<void, 'not_active' | HoldEffectError>> {
  return await transactionResult(tx, (sp) => releaseIn(sp, input, { actor, signal }))
}

async function releaseIn(
  tx: Tx,
  input: ReleaseHoldInput,
  run: { actor: AnyActor; signal: AbortSignal },
): Promise<Result<void, 'not_active' | HoldEffectError>> {
  const { actor, signal } = run
  signal.throwIfAborted()
  const [hold] = await tx
    .select()
    .from(caseHolds)
    .where(eq(caseHolds.id, input.holdId))
    .for('update')
  if (hold === undefined || hold.releasedOn !== null) return err('not_active')
  await tx
    .update(caseHolds)
    .set({
      releasedOn: input.releasedOn,
      releasedByTransitionId: input.byTransitionId,
      releaseSource: input.source ?? null,
    })
    .where(eq(caseHolds.id, input.holdId))
  const open = await tx
    .select()
    .from(clockPauses)
    .where(and(eq(clockPauses.holdId, input.holdId), isNull(clockPauses.resumedOn)))
  await tx
    .update(clockPauses)
    .set({ resumedOn: input.releasedOn })
    .where(and(eq(clockPauses.holdId, input.holdId), isNull(clockPauses.resumedOn)))
  const kind = holdKindOf(loadPack(), hold.holdKind)
  const label = kind?.label ?? hold.holdKind
  for (const clockId of new Set(open.map((p) => p.clockId))) {
    await resumeClock(tx, clockId, { actor, reason: label, ending: input.ending }, signal)
  }
  const released = await runHoldEffects(
    tx,
    {
      case: { kind: hold.caseKind, id: hold.caseId },
      specs: kind?.onRelease ?? [],
      on: input.releasedOn,
      actor,
      transitionId: input.byTransitionId,
    },
    signal,
  )
  return released ? ok(undefined) : err('hold_effect_failed')
}

export async function endHoldsOnClosure(tx: Tx, ref: CaseRef, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const held = await activeHolds(tx, ref)
  const closing = (await caseTransitionsFor(tx, ref)).at(-1)
  if (held.length === 0 || closing === undefined) return
  for (const hold of held) {
    await tx
      .update(caseHolds)
      .set({
        releasedOn: closing.effectiveOn,
        releasedByTransitionId: closing.id,
        releaseSource: 'terminal',
      })
      .where(eq(caseHolds.id, hold.id))
    await tx
      .update(clockPauses)
      .set({ resumedOn: closing.effectiveOn })
      .where(and(eq(clockPauses.holdId, hold.id), isNull(clockPauses.resumedOn)))
  }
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
