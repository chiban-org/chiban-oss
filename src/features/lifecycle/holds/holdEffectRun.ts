import { and, asc, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ADJUST_CLOCK } from '@/features/lifecycle/effects/adjustClockEffect'
import { CANCEL_OPEN_INSPECTIONS } from '@/features/lifecycle/effects/cancelInspections'
import type { EffectSpec } from '@/features/lifecycle/effects/params'
import { RESTORE_REVIEW_PERIOD } from '@/features/lifecycle/effects/restoreReviewPeriod'
import type { EffectContext, EffectDef } from '@/features/lifecycle/effects/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { CivilDate } from '@/types/civilDate'

const HOLD_EFFECT_DEFS: Readonly<Record<string, EffectDef>> = {
  cancel_open_inspections: CANCEL_OPEN_INSPECTIONS,
  adjust_clock: ADJUST_CLOCK,
  restore_review_period: RESTORE_REVIEW_PERIOD,
}

export interface HoldEffectRun {
  case: CaseRef
  specs: readonly EffectSpec[]
  on: CivilDate
  actor: AnyActor
  transitionId: string | null
}

async function openClocksOf(tx: Tx, ref: CaseRef, ruleKey: string) {
  return await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
    .for('update')
}

async function openClockOf(tx: Tx, ref: CaseRef, ruleKey: string) {
  return (await openClocksOf(tx, ref, ruleKey)).at(-1) ?? null
}

async function applyHoldEffect(
  tx: Tx,
  ctx: EffectContext,
  spec: EffectSpec,
  def: EffectDef,
): Promise<boolean> {
  const each =
    spec.type === 'adjust_clock' ? await openClocksOf(tx, ctx.case, spec.clock as string) : []
  if (each.length === 0) return (await def.apply(tx, ctx, spec)).ok
  for (const clock of each) {
    const one = { ...ctx, openClock: () => Promise.resolve(clock) }
    if (!(await def.apply(tx, one, spec)).ok) return false
  }
  return true
}

async function contextFor(tx: Tx, run: HoldEffectRun, signal: AbortSignal): Promise<EffectContext> {
  const row = await loadCaseRow(tx, run.case)
  if (row === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A held case has no row', { ...run.case })
  }
  return {
    case: run.case,
    transitionId: run.transitionId ?? '',
    outcome: null,
    recordedAt: new Date(),
    fromCategory: row.stateCategory,
    toCategory: row.stateCategory,
    effectiveOn: run.on,
    recordedBy: run.actor,
    payload: {},
    decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    parent: null,
    signal,
    lastEventSeq: 0,
    openClock: (ruleKey) => openClockOf(tx, run.case, ruleKey),
    startClock: () => Promise.resolve('not_bound'),
    emit: () => Promise.resolve(),
  }
}

export async function runHoldEffects(
  tx: Tx,
  run: HoldEffectRun,
  signal: AbortSignal,
): Promise<boolean> {
  if (run.specs.length === 0) return true
  const ctx = await contextFor(tx, run, signal)
  for (const spec of run.specs) {
    const def = HOLD_EFFECT_DEFS[spec.type]
    if (def === undefined) return false
    if (!(await applyHoldEffect(tx, ctx, spec, def))) return false
  }
  return true
}
