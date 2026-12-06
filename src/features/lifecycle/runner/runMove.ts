import type { Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { EFFECTS } from '@/features/lifecycle/effects/registry'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle, stateOf, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { type CaseRow, lockCaseRow, writeCaseState } from '@/features/lifecycle/store/caseRow'
import { appendCaseEvents, type CaseEventRow } from '@/features/lifecycle/store/events'
import { refsBelongTo } from '@/features/lifecycle/store/refs'
import { recordCaseTransition } from '@/features/lifecycle/store/transitions'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { runClockStep } from './clockStep'
import { admissibleRange, withinRange } from './dateRange'
import { effectContextFor } from './effectPort'
import {
  OperationOfLawPayloadSchema,
  outcomeEvents,
  type RecorderPath,
  recorderMayRecord,
  targetFor,
} from './moveChecks'
import { recorderAdmitted } from './moveRecorder'
import { reservedEventsFor } from './reservedEvents'
import type { MoveError, MoveInput, MoveRecord } from './types'

interface Scope {
  tx: Tx
  input: MoveInput
  signal: AbortSignal
  now: Date
  row: CaseRow
  lifecycle: Lifecycle
  transition: LifecycleTransition
}

interface CheckedPayload {
  payload: Record<string, unknown>
  outcome: string | null
  target: string | null
  firedOn: CivilDate | null
}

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

async function checkAdmission(scope: Scope): Promise<Result<RecorderPath, MoveError>> {
  const { tx, input, transition, row, signal, now } = scope
  const path = recorderMayRecord(input, transition)
  if (!(await recorderAdmitted(tx, path, { input, transition, row }, signal))) {
    return err('forbidden')
  }
  const loaded = loadPack()
  const switchOff =
    transition.requiresSwitch !== undefined &&
    !(loaded.switches ?? []).some((s) => s.key === transition.requiresSwitch && s.default)
  if (switchOff) return err('switch_off')
  const byLaw = path === 'system_by_law'
  if (
    !byLaw &&
    !withinRange(await admissibleRange(tx, input.case, now, signal), input.effectiveOn)
  ) {
    return err('date_out_of_range')
  }
  if (transition.when !== undefined) {
    const ctx = await loadFactContext(tx, input.case, signal, {}, now)
    if (!evaluateCondition({ ...ctx, moveOn: input.effectiveOn }, transition.when)) {
      return err('condition_unmet')
    }
  }
  return ok(path)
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
  return ok(checked)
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
    settingVersions: row.settingVersions,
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
      ...reserved.map((key) => ({ key, source: 'reserved' as const })),
      ...outcomeEvents(transition, checked.outcome).map((key) => ({
        key,
        source: 'transition' as const,
      })),
    ].map((e) => ({ ...e, effectiveOn: input.effectiveOn, sourceId: made.id })),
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

async function applyEffects(scope: Scope, record: MoveRecord): Promise<boolean> {
  const { tx, input, now, lifecycle, transition, signal } = scope
  const ctx = await effectContextFor(
    tx,
    {
      ref: input.case,
      transitionId: record.transitionId,
      effectiveOn: input.effectiveOn,
      recordedBy: input.recordedBy,
      lifecycle,
      recordedAt: now,
      decisionFacts: {},
    },
    signal,
  )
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
  const admitted = await checkAdmission(scope)
  if (!admitted.ok) return err(admitted.error)
  const checked = await checkPayload(scope, admitted.value)
  if (!checked.ok) return err(checked.error)
  await run.beforeWrite?.(tx)
  const { record, emitted } = await writeMove(scope, checked.value)
  if (!(await applyEffects(scope, record))) return err('effect_failed')
  await runClockStep(
    tx,
    {
      ref: input.case,
      lifecycle: scope.lifecycle,
      emitted,
      entered:
        checked.value.target === null
          ? null
          : stateOf(scope.lifecycle, checked.value.target).category,
      decisionFacts: {},
      now,
    },
    signal,
  )
  return ok(record)
}

export async function runMoveWith(
  tx: Tx,
  input: MoveInput,
  run: MoveRun,
): Promise<Result<MoveRecord, MoveError>> {
  await lockClosuresShared(tx)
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
