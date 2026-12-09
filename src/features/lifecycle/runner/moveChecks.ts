import { z } from 'zod'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { SYSTEM_RECORDED_PURPOSES } from '@/features/lifecycle/purposes'
import { vocabularyMoveProblems } from '@/features/lifecycle/vocabulary'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { civilDateSchema } from '@/features/packs/schema/rules'
import { slotDeciderCheck } from '@/features/slots/deciderSlot'
import { err, ok, type Result } from '@/types/result'
import type { CheckedPayload, Scope } from './moveScope'
import type { DeciderRef, MoveError, MoveInput } from './types'

export const OperationOfLawPayloadSchema = z.strictObject({
  outcome: z.string().min(1).nullable(),
  clock: z.string().min(1),
  trigger: z.enum(['on_elapse', 'on_request_after_elapse', 'on_finality', 'on_record']),
  due_on: civilDateSchema,
  fired_on: civilDateSchema,
})

export type RecorderPath =
  | 'staff'
  | 'staff_by_law'
  | 'applicant'
  | 'system_by_law'
  | 'system_child'
  | 'system_engine'
  | 'forbidden'

export function deciderFits(
  t: LifecycleTransition,
  decidedBy: DeciderRef,
  boardKind: string | null,
  roles: readonly string[],
): boolean {
  if (decidedBy.kind === 'reserved') return t.actors.includes(decidedBy.actor)
  if (decidedBy.kind === 'slot') return t.actors.includes(decidedBy.slot)
  if (decidedBy.kind === 'body') return boardKind !== null && t.actors.includes(boardKind)
  return t.actors.includes('official') || roles.some((role) => t.actors.includes(role))
}

const TOWN_RESERVED_ACTORS: readonly string[] = ['town_clerk', 'official']

export async function slotDeciderAdmits(
  scope: Scope,
  checked: CheckedPayload,
): Promise<Result<void, 'forbidden'>> {
  const { input, lifecycle, transition, row, tx, signal } = scope
  const decider = input.decidedBy
  if (decider.kind === 'reserved' && !TOWN_RESERVED_ACTORS.includes(decider.actor)) {
    return ok(undefined)
  }
  const fromCategory = stateOf(lifecycle, row.state).category
  return await slotDeciderCheck(
    tx,
    {
      case: input.case,
      lifecycle,
      transition,
      fromState: row.state,
      fromCategory,
      toCategory:
        checked.target === null ? fromCategory : stateOf(lifecycle, checked.target).category,
      byLaw: transition.operationOfLaw !== undefined,
      effectiveOn: input.effectiveOn,
      recordedBy: input.recordedBy,
      decidedBy: input.decidedBy,
      kindInput: input.kindInput,
    },
    input.decidedBy,
    signal,
  )
}

export function targetFor(
  t: LifecycleTransition,
  outcome: string | null,
): Result<string | null, 'unmapped'> {
  if (t.to === undefined) return ok(null)
  if (typeof t.to === 'string') return ok(t.to)
  const mapped = outcome === null || !Object.hasOwn(t.to, outcome) ? undefined : t.to[outcome]
  return mapped === undefined ? err('unmapped') : ok(mapped)
}

function reservedListed(input: MoveInput, t: LifecycleTransition, actor?: string): boolean {
  const { decidedBy } = input
  if (decidedBy.kind !== 'reserved') return false
  return actor === undefined ? t.actors.includes(decidedBy.actor) : decidedBy.actor === actor
}

function systemPath(input: MoveInput, t: LifecycleTransition): RecorderPath {
  if (input.via !== undefined) {
    return input.decidedBy.kind !== 'reserved' || reservedListed(input, t)
      ? 'system_child'
      : 'forbidden'
  }
  const engineRecorded = t.purpose !== undefined && SYSTEM_RECORDED_PURPOSES.includes(t.purpose)
  const lawful = engineRecorded && t.actors.includes('operation_of_law')
  return lawful && reservedListed(input, t, 'operation_of_law') ? 'system_engine' : 'forbidden'
}

function byLawPath(input: MoveInput, t: LifecycleTransition): RecorderPath {
  const { recordedBy, via } = input
  if (!reservedListed(input, t, 'operation_of_law') || via !== undefined) return 'forbidden'
  if (t.operationOfLaw?.trigger === 'on_record') {
    return recordedBy.kind === 'staff' ? 'staff_by_law' : 'forbidden'
  }
  return recordedBy.kind === 'system' ? 'system_by_law' : 'forbidden'
}

export function recorderMayRecord(input: MoveInput, t: LifecycleTransition): RecorderPath {
  const { recordedBy, via } = input
  if (t.operationOfLaw !== undefined) return byLawPath(input, t)
  if (recordedBy.kind === 'system') return systemPath(input, t)
  if (via !== undefined) return 'forbidden'
  if (recordedBy.kind === 'public') {
    return reservedListed(input, t, 'applicant') && t.actors.includes('applicant')
      ? 'applicant'
      : 'forbidden'
  }
  return 'staff'
}

export function outcomeEvents(t: LifecycleTransition, outcome: string | null): string[] {
  const chosen = outcome === null ? [] : (t.outcomeEmits?.[outcome] ?? [])
  return [...(t.emits ?? []), ...chosen]
}

export async function vocabularyRefusal(
  scope: Scope,
  payload: Readonly<Record<string, unknown>>,
): Promise<MoveError | null> {
  const problems = await vocabularyMoveProblems(
    scope.tx,
    {
      case: scope.input.case,
      transition: scope.transition,
      payload,
      effectiveOn: scope.input.effectiveOn,
      now: scope.now,
    },
    scope.signal,
  )
  if (problems.some((p) => p.as === 'payload_invalid')) return 'payload_invalid'
  return problems.length > 0 ? 'condition_unmet' : null
}

export function instancePayload(
  t: LifecycleTransition,
  payload: Readonly<Record<string, unknown>>,
): { payload?: Record<string, unknown> } {
  const value = t.instanceField === undefined ? undefined : payload[t.instanceField]
  return typeof value === 'string' ? { payload: { instance_key: value } } : {}
}
