import { and, asc, eq, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseHolds, clockPauses, clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { EndingEvents } from './clockEnds'
import { resumeClock } from './holdClocks'
import { runHoldEffects } from './holdEffectRun'
import { holdKindOf, pausedRuleKeys } from './holdKindRules'
import type { HoldEffectError } from './holdPlacement'
import { endEpisodeLimitClocks } from './limitClocks'
import { releaseReachedHolds } from './parcelReach'

export type HoldRow = typeof caseHolds.$inferSelect

export type HoldSource =
  | CaseRef
  | { kind: 'development_hold'; id: string }
  | { kind: 'escrow_account'; id: string }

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

async function pausedClocks(db: DbOrTx, ref: CaseRef) {
  return await db
    .select({ id: clocks.id, ruleKey: clocks.ruleKey })
    .from(clockPauses)
    .innerJoin(clocks, eq(clocks.id, clockPauses.clockId))
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.status, 'stopped'),
        isNull(clockPauses.resumedOn),
      ),
    )
}

export async function heldClockRules(db: DbOrTx, ref: CaseRef): Promise<Set<string>> {
  return new Set((await pausedClocks(db, ref)).map((r) => r.ruleKey))
}

export async function pausedClockIds(db: DbOrTx, ref: CaseRef): Promise<Set<string>> {
  return new Set((await pausedClocks(db, ref)).map((r) => r.id))
}

export type { HoldEffectError, PlaceHoldInput } from './holdPlacement'
export { placeHold } from './holdPlacement'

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
  await endEpisodeLimitClocks(tx, hold, kind, input.source ?? null)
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
  if (!released) return err('hold_effect_failed')
  const reached = await releaseLaterCases(
    tx,
    hold,
    { releasedOn: input.releasedOn, byTransitionId: input.byTransitionId, actor },
    signal,
  )
  return reached ? ok(undefined) : err('hold_effect_failed')
}

function reachesLaterCases(hold: HoldRow): boolean {
  if (hold.sourceKind !== hold.caseKind || hold.sourceId !== hold.caseId) return false
  return holdKindOf(loadPack(), hold.holdKind)?.reachesLaterCasesAtParcel !== undefined
}

async function releaseLaterCases(
  tx: Tx,
  hold: HoldRow,
  release: { releasedOn: CivilDate; byTransitionId: string | null; actor: AnyActor },
  signal: AbortSignal,
): Promise<boolean> {
  if (!reachesLaterCases(hold)) return true
  return await releaseReachedHolds(
    tx,
    {
      source: { kind: hold.caseKind, id: hold.caseId },
      holdKind: hold.holdKind,
      ...release,
      now: new Date(),
    },
    signal,
  )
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
    const reached = await releaseLaterCases(
      tx,
      hold,
      {
        releasedOn: closing.effectiveOn as CivilDate,
        byTransitionId: closing.id,
        actor: { kind: 'system', job: 'case-holds' },
      },
      signal,
    )
    if (!reached) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A hold reaching a later case could not end', {
        holdId: hold.id,
      })
    }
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
