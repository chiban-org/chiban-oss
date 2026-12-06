import { z } from 'zod'
import { SYSTEM_RECORDED_PURPOSES } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { civilDateSchema } from '@/features/packs/schema/rules'
import { err, ok, type Result } from '@/types/result'
import type { DeciderRef, MoveInput } from './types'

export const OperationOfLawPayloadSchema = z.strictObject({
  outcome: z.string().min(1).nullable(),
  clock: z.string().min(1),
  trigger: z.enum(['on_elapse', 'on_request_after_elapse', 'on_finality']),
  due_on: civilDateSchema,
  fired_on: civilDateSchema,
})

export type RecorderPath =
  | 'staff'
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
  if (decidedBy.kind === 'body') return boardKind !== null && t.actors.includes(boardKind)
  return t.actors.includes('official') || roles.some((role) => t.actors.includes(role))
}

export function targetFor(
  t: LifecycleTransition,
  outcome: string | null,
): Result<string | null, 'unmapped'> {
  if (t.to === undefined) return ok(null)
  if (typeof t.to === 'string') return ok(t.to)
  const mapped = outcome === null || !Object.hasOwn(t.to, outcome) ? undefined : t.to[outcome]
  return typeof mapped === 'string' ? ok(mapped) : err('unmapped')
}

function reservedListed(input: MoveInput, t: LifecycleTransition, actor?: string): boolean {
  const { decidedBy } = input
  if (decidedBy.kind !== 'reserved') return false
  return actor === undefined ? t.actors.includes(decidedBy.actor) : decidedBy.actor === actor
}

function systemPath(input: MoveInput, t: LifecycleTransition): RecorderPath {
  if (input.via !== undefined) return reservedListed(input, t) ? 'system_child' : 'forbidden'
  const engineRecorded = t.purpose !== undefined && SYSTEM_RECORDED_PURPOSES.includes(t.purpose)
  const lawful = engineRecorded && t.actors.includes('operation_of_law')
  return lawful && reservedListed(input, t, 'operation_of_law') ? 'system_engine' : 'forbidden'
}

export function recorderMayRecord(input: MoveInput, t: LifecycleTransition): RecorderPath {
  const { recordedBy, via } = input
  if (t.operationOfLaw !== undefined) {
    const lawful = reservedListed(input, t, 'operation_of_law')
    return lawful && recordedBy.kind === 'system' && via === undefined
      ? 'system_by_law'
      : 'forbidden'
  }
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
