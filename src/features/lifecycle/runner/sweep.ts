import { eq } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Db, Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { requireDue } from '@/features/clocks/clockDue'
import { dueHasPassed } from '@/features/clocks/pastDue'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { heldCaseRefs, releaseElapsedHoldsOf } from '@/features/lifecycle/holds/holdSweep'
import { lockParentFirst } from '@/features/lifecycle/links/parentLocks'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { deferredAuditCount } from './deferredFees'
import { effectiveDateOf, firedOnOf } from './effectiveDate'
import { runMoveWith } from './runMove'
import {
  certifiedRequest,
  consequenceSwitchedOff,
  lifecycleCandidates,
  packFiresLifecycleOutcomes,
} from './sweepCandidates'
import type { SweepResult } from './types'

const SYSTEM = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const

type Chosen = { outcome: string | null } | null

async function chooseOutcome(
  tx: Tx,
  scope: { ref: CaseRef; transition: LifecycleTransition; today: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<Chosen> {
  const spec = scope.transition.operationOfLaw
  if (spec === undefined) return null
  const loaded = await loadFactContext(tx, scope.ref, signal, {}, scope.now)
  const ctx = { ...loaded, today: scope.today }
  if (spec.precondition !== undefined && !evaluateCondition(ctx, spec.precondition)) return null
  if (spec.select === undefined) return { outcome: null }
  const hit = spec.select.find((s) => evaluateCondition(ctx, s.when))
  return hit === undefined || hit.outcome === null ? null : { outcome: hit.outcome }
}

function firstMatching(lifecycle: Lifecycle, clock: ClockRow, state: string) {
  return lifecycle.transitions.find(
    (t) =>
      t.operationOfLaw?.clock === clock.ruleKey &&
      t.operationOfLaw.trigger !== 'on_record' &&
      [t.from].flat().includes(state),
  )
}

async function stillPastDue(
  tx: Tx,
  clock: ClockRow,
  at: { today: CivilDate; now: Date },
): Promise<ClockRow | null> {
  const [fresh] = await tx.select().from(clocks).where(eq(clocks.id, clock.id)).for('update')
  const open = fresh?.status === 'running' || fresh?.status === 'overdue'
  return fresh !== undefined && open && dueHasPassed(fresh, at.today, at.now) ? fresh : null
}

async function fire(
  tx: Tx,
  scope: {
    ref: CaseRef
    clock: ClockRow
    transition: LifecycleTransition
    outcome: string | null
    effectiveOn: CivilDate
    rowVersion: number
  },
  signal: AbortSignal,
  now: Date,
) {
  const due = requireDue(scope.clock)
  const moved = await runMoveWith(
    tx,
    {
      case: scope.ref,
      transitionKey: scope.transition.key,
      expectedRowVersion: scope.rowVersion,
      payload: {
        outcome: scope.outcome,
        clock: scope.clock.ruleKey,
        trigger: scope.transition.operationOfLaw?.trigger,
        due_on: due,
        fired_on: firedOnOf(scope.clock),
      },
      effectiveOn: scope.effectiveOn,
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
      recordedBy: SYSTEM,
    },
    {
      signal,
      now,
      beforeWrite: async (sp) => {
        if (scope.transition.operationOfLaw?.trigger === 'on_request_after_elapse') return
        await sp.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, scope.clock.id))
      },
    },
  )
  return moved.ok ? ok(undefined) : err(moved.error)
}

async function firingTransition(
  tx: Tx,
  scope: { lifecycle: Lifecycle; clock: ClockRow; state: string },
  switchedOff: () => void,
): Promise<LifecycleTransition | null> {
  const transition = firstMatching(scope.lifecycle, scope.clock, scope.state)
  if (transition?.operationOfLaw === undefined) return null
  if ((await consequenceSwitchedOff(tx, [scope.clock.id])).size === 0) return transition
  switchedOff()
  return null
}

async function sweepOne(
  tx: Tx,
  candidate: { clock: ClockRow; ref: CaseRef },
  run: { today: CivilDate; signal: AbortSignal; now: Date },
  result: SweepResult,
): Promise<void> {
  const row = await lockCaseRow(tx, candidate.ref)
  const clock = await stillPastDue(tx, candidate.clock, run)
  if (
    row === null ||
    row.lifecycleKey === null ||
    row.lifecycleVersion === null ||
    clock === null
  ) {
    return
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = await firingTransition(tx, { lifecycle, clock, state: row.state }, () =>
    result.noOutcome.push(caseLabel(candidate.ref)),
  )
  const spec = transition?.operationOfLaw
  if (transition === null || spec === undefined) return
  const requestedOn =
    spec.trigger === 'on_request_after_elapse'
      ? certifiedRequest(await caseTransitionsFor(tx, candidate.ref), loadPack(), clock)
      : null
  if (spec.trigger === 'on_request_after_elapse' && requestedOn === null) return
  const chosen = await chooseOutcome(tx, { ref: candidate.ref, transition, ...run }, run.signal)
  const effectiveOn = effectiveDateOf(spec.effectiveOn, clock, requestedOn)
  const label = caseLabel(candidate.ref)
  if (chosen === null || effectiveOn === null) {
    result.noOutcome.push(label)
    return
  }
  const deferredBefore = await deferredAuditCount(tx, candidate.ref)
  const fired = await fire(
    tx,
    {
      ref: candidate.ref,
      clock,
      transition,
      outcome: chosen.outcome,
      effectiveOn,
      rowVersion: row.rowVersion,
    },
    run.signal,
    run.now,
  )
  if (!fired.ok) {
    result.failures.push(`${label}: ${fired.error}`)
    return
  }
  result.fired.push(label)
  if ((await deferredAuditCount(tx, candidate.ref)) > deferredBefore)
    result.feesDeferred.push(label)
}

async function lockParentsOfDueMoves(
  tx: Tx,
  ref: CaseRef,
  at: { today: CivilDate; now: Date },
): Promise<void> {
  if (!packFiresLifecycleOutcomes(loadPack())) return
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  for (const candidate of await lifecycleCandidates(tx, at, ref)) {
    const transition = firstMatching(lifecycle, candidate.clock, row.state)
    if (transition !== undefined) await lockParentFirst(tx, ref, transition)
  }
}

function casesInIdOrder(refs: readonly CaseRef[]): CaseRef[] {
  const byLabel = new Map(refs.map((r) => [caseLabel(r), r]))
  return [...byLabel.values()].sort((a, b) =>
    a.id === b.id ? a.kind.localeCompare(b.kind) : a.id.localeCompare(b.id),
  )
}

interface CasePass {
  today: CivilDate
  signal: AbortSignal
  now: Date
  result: SweepResult
}

async function sweepCaseIn(tx: Tx, ref: CaseRef, pass: CasePass): Promise<void> {
  const { today, signal, now, result } = pass
  await lockParentsOfDueMoves(tx, ref, pass)
  await lockVestingPartners(tx, ref)
  const failure = await releaseElapsedHoldsOf(tx, ref, today, signal)
  if (failure !== null) result.failures.push(failure)
  if (!packFiresLifecycleOutcomes(loadPack())) return
  for (const candidate of await lifecycleCandidates(tx, { today, now }, ref)) {
    signal.throwIfAborted()
    await sweepOne(tx, candidate, { today, signal, now }, result)
  }
}

async function dueCases(tx: Tx, today: CivilDate, now: Date): Promise<CaseRef[]> {
  const lifecycle = packFiresLifecycleOutcomes(loadPack())
    ? await lifecycleCandidates(tx, { today, now })
    : []
  const held = await heldCaseRefs(tx, today)
  return casesInIdOrder([...held, ...lifecycle.map((c) => c.ref)])
}

const emptyResult = (): SweepResult => ({
  fired: [],
  noOutcome: [],
  feesDeferred: [],
  failures: [],
})

export async function sweepLifecycleOutcomes(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<SweepResult> {
  const pass = { today, signal, now, result: emptyResult() }
  await lockClosuresShared(tx)
  for (const ref of await dueCases(tx, today, now)) {
    signal.throwIfAborted()
    await sweepCaseIn(tx, ref, pass)
  }
  return pass.result
}

export async function sweepEachCaseOnItsOwn(
  db: Db,
  today: CivilDate,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<SweepResult> {
  const pass = { today, signal, now, result: emptyResult() }
  const refs = await db.transaction((tx) => dueCases(tx, today, now))
  for (const ref of refs) {
    signal.throwIfAborted()
    await db.transaction(async (tx) => {
      await lockClosuresShared(tx)
      await sweepCaseIn(tx, ref, pass)
    })
  }
  return pass.result
}

export async function sweepCase(
  tx: Tx,
  ref: CaseRef,
  today: CivilDate,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<SweepResult> {
  const result: SweepResult = { fired: [], noOutcome: [], feesDeferred: [], failures: [] }
  await lockClosuresShared(tx)
  await lockParentsOfDueMoves(tx, ref, { today, now })
  await lockVestingPartners(tx, ref)
  for (const candidate of await lifecycleCandidates(tx, { today, now }, ref)) {
    signal.throwIfAborted()
    await sweepOne(tx, candidate, { today, signal, now }, result)
  }
  return result
}
