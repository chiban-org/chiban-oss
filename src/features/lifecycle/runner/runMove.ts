import type { Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import { settingVersionsFor } from '@/features/config/settingVersions'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { catchUpDerivedEvents } from '@/features/lifecycle/clocks/derivedEventStep'
import { EFFECTS } from '@/features/lifecycle/effects/registry'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { pinnedLifecycle, stateOf, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { NO_MAJORITY_OUTCOME } from '@/features/lifecycle/steps/bodyVoteParams'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseRow, lockCaseRow, writeCaseState } from '@/features/lifecycle/store/caseRow'
import { appendCaseEvents, type CaseEventRow } from '@/features/lifecycle/store/events'
import { refsBelongTo } from '@/features/lifecycle/store/refs'
import { recordCaseTransition } from '@/features/lifecycle/store/transitions'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { afterCaseEvents } from './afterEvents'
import { runClockStep } from './clockStep'
import { effectContextFor } from './effectPort'
import { decisionFactsFor, kindBeforeMove, runAfterWrite, runKindHook } from './hookMove'
import { checkAdmission, checkTarget } from './moveAdmission'
import {
  instancePayload,
  OperationOfLawPayloadSchema,
  outcomeEvents,
  type RecorderPath,
  recorderMayRecord,
  slotDeciderAdmits,
  targetFor,
  vocabularyRefusal,
} from './moveChecks'
import { recorderAdmitted } from './moveRecorder'
import type { CheckedPayload, Scope } from './moveScope'
import { reservedEventsFor, withAliases } from './reservedEvents'
import { lockTargetSharedWithNode } from './sharedNodeTarget'
import type { MoveError, MoveInput, MoveRecord } from './types'

async function loadScope(
  tx: Tx,
  input: MoveInput,
  signal: AbortSignal,
  now: Date,
): Promise<Result<Scope, MoveError>> {
  const row = await lockCaseRow(tx, input.case)
  if (
    row === null ||
    row.lifecycleKey === null ||
    row.lifecycleVersion === null ||
    row.state === PRE_FILING_STATE
  ) {
    return err('invalid_transition')
  }
  if (row.rowVersion !== input.expectedRowVersion) return err('stale_version')
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = transitionOf(lifecycle, input.transitionKey)
  const from = transition === null ? [] : [transition.from].flat()
  if (transition === null || !from.includes(row.state)) return err('invalid_transition')
  return ok({ tx, input, signal, now, row, lifecycle, transition })
}

function parsePayload(scope: Scope, byLaw: boolean): CheckedPayload | null {
  const { input, transition } = scope
  if (byLaw) {
    const parsed = OperationOfLawPayloadSchema.safeParse(input.payload)
    if (!parsed.success) return null
    const target = targetFor(transition, parsed.data.outcome)
    if (!target.ok) return null
    return {
      payload: parsed.data,
      outcome: parsed.data.outcome,
      target: target.value,
      firedOn: parsed.data.fired_on,
    }
  }
  const def = STEP_TYPES[transition.action.type]
  const action = transition.action as StepAction
  const parsed = def.payloadSchema(action).safeParse(input.payload)
  if (!parsed.success) return null
  const payload = parsed.data as Record<string, unknown>
  if (payload[def.dateKey] !== input.effectiveOn) return null
  const outcome = def.outcomes(action) === null ? null : (payload.outcome as string)
  const target = targetFor(transition, outcome)
  return target.ok ? { payload, outcome, target: target.value, firedOn: null } : null
}

async function checkPayload(
  scope: Scope,
  path: RecorderPath,
): Promise<Result<CheckedPayload, MoveError>> {
  const byLaw = path === 'system_by_law'
  const checked = parsePayload(scope, byLaw)
  if (checked === null) return err('payload_invalid')
  if (byLaw) return ok(checked)
  const def = STEP_TYPES[scope.transition.action.type]
  if (path === 'applicant' && def.publicMayRecord?.(checked.payload) === false) {
    return err('forbidden')
  }
  const refs = def.refs(checked.payload)
  if (!(await refsBelongTo(scope.tx, scope.input.case, refs))) return err('payload_invalid')
  const ctx = {
    case: scope.input.case,
    transition: scope.transition,
    effectiveOn: scope.input.effectiveOn,
    signal: scope.signal,
    now: scope.now,
    decidedBy: scope.input.decidedBy,
  }
  const problem = await def.problem?.(scope.tx, ctx, checked.payload)
  if (typeof problem === 'string') return err('payload_invalid')
  const derived = (await def.derive?.(scope.tx, ctx, checked.payload)) ?? checked.payload
  return ok({ ...checked, payload: derived })
}

async function writeMove(
  scope: Scope,
  checked: CheckedPayload,
): Promise<{ record: MoveRecord; emitted: CaseEventRow[] }> {
  const { tx, input, now, row, lifecycle, transition } = scope
  const made = await recordCaseTransition(tx, {
    caseKind: input.case.kind,
    caseId: input.case.id,
    lifecycleKey: lifecycle.key,
    lifecycleVersion: lifecycle.version,
    transitionKey: transition.key,
    fromState: row.state,
    toState: checked.target,
    outcome: checked.outcome,
    stepType: transition.action.type,
    payload: checked.payload,
    decidedBy: input.decidedBy,
    recordedBy: input.recordedBy.kind === 'system' ? null : input.recordedBy.userId,
    effectiveOn: input.effectiveOn,
    settingVersions: await settingVersionsFor(tx, row, input.effectiveOn, scope.signal),
    recordedAt: now,
    firedOn: checked.firedOn,
  })
  const rowVersion = row.rowVersion + 1
  await writeCaseState(tx, input.case, {
    state: checked.target ?? row.state,
    stateCategory: stateOf(lifecycle, checked.target ?? row.state).category,
    rowVersion,
  })
  const reserved =
    checked.target === null
      ? []
      : reservedEventsFor(
          stateOf(lifecycle, row.state).category,
          stateOf(lifecycle, checked.target).category,
        )
  const events = await appendCaseEvents(
    tx,
    input.case,
    [
      ...withAliases(input.case, lifecycle, reserved).map((key) => ({
        key,
        source: 'reserved' as const,
      })),
      ...outcomeEvents(transition, checked.outcome).map((key) => ({
        key,
        source: 'transition' as const,
      })),
    ].map((e) => ({
      ...e,
      effectiveOn: input.effectiveOn,
      sourceId: made.id,
      ...instancePayload(transition, checked.payload),
    })),
    now,
  )
  const record = {
    transitionId: made.id,
    fromState: row.state,
    toState: checked.target,
    outcome: checked.outcome,
    rowVersion,
    events: events.map((e) => ({ key: e.key, seq: e.seq })),
  }
  return { record, emitted: events }
}

async function applyEffects(
  scope: Scope,
  record: MoveRecord,
  checked: CheckedPayload,
): Promise<boolean> {
  if (checked.outcome === NO_MAJORITY_OUTCOME) return true
  const { tx, input, now, lifecycle, transition, signal } = scope
  const ctx = await effectContextFor(
    tx,
    {
      ref: input.case,
      transitionId: record.transitionId,
      outcome: checked.outcome,
      fromCategory: stateOf(lifecycle, scope.row.state).category,
      toCategory: stateOf(lifecycle, checked.target ?? scope.row.state).category,
      effectiveOn: input.effectiveOn,
      recordedBy: input.recordedBy,
      lifecycle,
      recordedAt: now,
      decisionFacts: decisionFactsFor(checked.outcome),
      viaLinkId: input.via?.linkId,
      payload: checked.payload,
      decidedBy: input.decidedBy,
    },
    signal,
  )
  await lockTargetSharedWithNode(tx, ctx, transition.effects ?? [])
  for (const spec of transition.effects ?? []) {
    const applied = await EFFECTS[spec.type].apply(tx, ctx, spec)
    if (!applied.ok) return false
  }
  return true
}

export interface MoveRun {
  signal: AbortSignal
  now: Date
  beforeWrite?: (tx: Tx) => Promise<void>
}

async function perform(
  tx: Tx,
  input: MoveInput,
  run: MoveRun,
): Promise<Result<MoveRecord, MoveError>> {
  const { signal, now } = run
  const loaded = await loadScope(tx, input, signal, now)
  if (!loaded.ok) return err(loaded.error)
  const scope = loaded.value
  await catchUpDerivedEvents(tx, input.case, now, signal)
  const admitted = await checkAdmission(scope)
  if (!admitted.ok) return err(admitted.error)
  const checked = await checkPayload(scope, admitted.value)
  if (!checked.ok) return err(checked.error)
  const refused = await vocabularyRefusal(scope, checked.value.payload)
  if (refused !== null) return err(refused)
  const into = await checkTarget(scope, admitted.value, checked.value.target)
  if (!into.ok) return err(into.error)
  const slot = await slotDeciderAdmits(scope, checked.value)
  if (!slot.ok) return err(slot.error)
  const before = await kindBeforeMove(scope, checked.value)
  if (!before.ok) return err(before.error)
  await run.beforeWrite?.(tx)
  const { record, emitted } = await writeMove(scope, checked.value)
  await runAfterWrite(scope, checked.value)
  if (!(await applyEffects(scope, record, checked.value))) return err('effect_failed')
  if (!(await runKindHook(scope, checked.value, record))) return err('effect_failed')
  const entered =
    checked.value.target === null ? null : stateOf(scope.lifecycle, checked.value.target).category
  await runClockStep(
    tx,
    {
      ref: input.case,
      lifecycle: scope.lifecycle,
      emitted,
      entered,
      decisionFacts: decisionFactsFor(checked.value.outcome),
      keepsFollowUps:
        CASE_KIND_HOOKS[input.case.kind]?.closureKeepsFollowUps?.(input.kindInput) ?? true,
      now,
    },
    signal,
  )
  await afterCaseEvents(tx, input.case, emitted, entered, signal, now)
  await refreshDisclosure(tx, input.case, now, signal)
  return ok(record)
}

export async function runMoveWith(
  tx: Tx,
  input: MoveInput,
  run: MoveRun,
): Promise<Result<MoveRecord, MoveError>> {
  await lockClosuresShared(tx)
  await lockVestingPartners(tx, input.case)
  return await transactionResult(tx, (sp) => perform(sp, input, run))
}

export async function runMove(
  tx: Tx,
  input: MoveInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<MoveRecord, MoveError>> {
  return await runMoveWith(tx, input, { signal, now })
}
