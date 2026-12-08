import type { DecisionFacts } from '@/features/clocks/startFacts'
import { CASE_KIND_HOOKS, type RecordedMove } from '@/features/lifecycle/kinds/registry'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { ok, type Result } from '@/types/result'
import { OperationOfLawPayloadSchema } from './moveChecks'
import type { CheckedPayload, Scope } from './moveScope'
import type { MoveError, MoveRecord } from './types'

export function decisionFactsFor(outcome: string | null): DecisionFacts {
  const found = DECISION_OUTCOMES.find((o) => o === outcome)
  return found === undefined ? {} : { outcome: found }
}

function byLawClockOf(
  transition: LifecycleTransition,
  payload: Record<string, unknown>,
): RecordedMove['byLawClock'] {
  if (transition.operationOfLaw === undefined) return null
  const parsed = OperationOfLawPayloadSchema.safeParse(payload)
  return parsed.success ? { ruleKey: parsed.data.clock, dueOn: parsed.data.due_on } : null
}

export async function runAfterWrite(scope: Scope, checked: CheckedPayload): Promise<void> {
  const { input, transition, tx, signal, now } = scope
  if (transition.operationOfLaw !== undefined) return
  await STEP_TYPES[transition.action.type].afterWrite?.(
    tx,
    {
      case: input.case,
      transition,
      effectiveOn: input.effectiveOn,
      signal,
      now,
      recordedBy: input.recordedBy,
    },
    checked.payload,
  )
}

export async function kindBeforeMove(
  scope: Scope,
  checked: CheckedPayload,
): Promise<Result<void, MoveError>> {
  const { input, lifecycle, transition, row, tx, signal } = scope
  const beforeMove = CASE_KIND_HOOKS[input.case.kind]?.beforeMove
  if (beforeMove === undefined) return ok(undefined)
  const fromCategory = stateOf(lifecycle, row.state).category
  const toCategory =
    checked.target === null ? fromCategory : stateOf(lifecycle, checked.target).category
  return await beforeMove(
    tx,
    {
      case: input.case,
      lifecycle,
      transition,
      fromState: row.state,
      fromCategory,
      toCategory,
      byLaw: transition.operationOfLaw !== undefined,
      effectiveOn: input.effectiveOn,
      recordedBy: input.recordedBy,
      decidedBy: input.decidedBy,
      kindInput: input.kindInput ?? null,
    },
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
    byLawClock: byLawClockOf(transition, checked.payload),
    recordedAt: now,
    kindInput: input.kindInput ?? null,
  }
  return (await hook.afterMove(scope.tx, move, signal)).ok
}
