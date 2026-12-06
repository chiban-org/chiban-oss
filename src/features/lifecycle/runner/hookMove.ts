import type { DecisionFacts } from '@/features/clocks/startFacts'
import { CASE_KIND_HOOKS, type RecordedMove } from '@/features/lifecycle/kinds/registry'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import type { CheckedPayload, Scope } from './moveScope'
import type { MoveRecord } from './types'

export function decisionFactsFor(outcome: string | null): DecisionFacts {
  const found = DECISION_OUTCOMES.find((o) => o === outcome)
  return found === undefined ? {} : { outcome: found }
}

export async function runAfterWrite(scope: Scope, checked: CheckedPayload): Promise<void> {
  const { input, transition, tx, signal, now } = scope
  if (transition.operationOfLaw !== undefined) return
  await STEP_TYPES[transition.action.type].afterWrite?.(
    tx,
    { case: input.case, transition, effectiveOn: input.effectiveOn, signal, now },
    checked.payload,
  )
}

export async function kindAdmits(scope: Scope, checked: CheckedPayload): Promise<boolean> {
  const { input, lifecycle, transition, row, tx, signal } = scope
  const admits = CASE_KIND_HOOKS[input.case.kind]?.admits
  if (admits === undefined) return true
  const fromCategory = stateOf(lifecycle, row.state).category
  const toCategory =
    checked.target === null ? fromCategory : stateOf(lifecycle, checked.target).category
  const byLaw = transition.operationOfLaw !== undefined
  const effectiveOn = input.effectiveOn
  return await admits(
    tx,
    { case: input.case, fromCategory, toCategory, byLaw, effectiveOn },
    signal,
  )
}

export async function runKindHook(
  scope: Scope,
  checked: CheckedPayload,
  record: MoveRecord,
): Promise<boolean> {
  const { input, lifecycle, transition, row, now, signal } = scope
  const hook = CASE_KIND_HOOKS[input.case.kind]
  if (hook === undefined) return true
  const fromCategory = stateOf(lifecycle, row.state).category
  const move: RecordedMove = {
    case: input.case,
    transitionId: record.transitionId,
    lifecycle,
    transition,
    fromState: row.state,
    toState: checked.target,
    fromCategory,
    toCategory:
      checked.target === null ? fromCategory : stateOf(lifecycle, checked.target).category,
    outcome: checked.outcome,
    byLaw: transition.operationOfLaw !== undefined,
    recordedBy: input.recordedBy,
    effectiveOn: input.effectiveOn,
    firedOn: checked.firedOn,
    recordedAt: now,
  }
  return (await hook.afterMove(scope.tx, move, signal)).ok
}
