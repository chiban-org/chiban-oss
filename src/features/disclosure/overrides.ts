import type { Capability } from '@/constants/capabilities'
import type { Tx } from '@/db/client'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { liveDisclosure, replaceDisclosure } from './store'

export type DisclosureError =
  | 'forbidden'
  | 'ground_required'
  | 'summary_missing'
  | 'review_incomplete'

export interface DisclosureInput {
  case: CaseRef
  disclosed: boolean
  ground: string
  decidedOn: CivilDate
}

const STAFF_DISCLOSURE: LifecycleTransition = {
  key: 'disclose',
  label: 'Disclose',
  from: 'any',
  action: { type: 'staff_action' },
  actors: ['official'],
}

function capabilityFor(kind: CaseRef['kind']): Capability {
  return (
    CASE_KIND_HOOKS[kind]?.recorderCapability?.(STAFF_DISCLOSURE) ??
    STEP_TYPES.staff_action.capability
  )
}

export async function recordDisclosure(
  tx: Tx,
  actor: Actor,
  input: DisclosureInput,
  signal: AbortSignal,
  now: Date,
): Promise<Result<void, DisclosureError>> {
  signal.throwIfAborted()
  const ref = input.case
  if (!(await hasCapability(tx, actor.userId, capabilityFor(ref.kind), signal))) {
    return err('forbidden')
  }
  const ground = input.ground.trim()
  if (ground === '') return err('ground_required')
  await lockClosuresShared(tx)
  if ((await lockCaseRow(tx, ref)) === null) return err('forbidden')
  if (input.disclosed) {
    const ready = await CASE_KIND_HOOKS[ref.kind]?.beforeDisclose?.(tx, ref, signal)
    if (ready !== undefined && !ready.ok) return err(ready.error)
  }
  const before = await liveDisclosure(tx, ref, 'override')
  await replaceDisclosure(
    tx,
    ref,
    {
      source: 'override',
      disclosed: input.disclosed,
      ground,
      decidedBy: actor.userId,
      decidedOn: input.decidedOn,
    },
    now,
  )
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'case.disclosure_recorded',
      entityType: ref.kind,
      entityId: ref.id,
      before: before === null ? null : { disclosed: before.disclosed, ground: before.ground },
      after: { disclosed: input.disclosed, ground, decidedOn: input.decidedOn },
    },
    signal,
  )
  return ok(undefined)
}
