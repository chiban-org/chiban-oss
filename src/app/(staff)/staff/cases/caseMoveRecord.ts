import { loadActor } from '@/features/auth/actor'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { lockParentFirst } from '@/features/lifecycle/links/parentLocks'
import { chosenDecider, deciderOfChoice } from '@/features/lifecycle/panel/moveDeciderInput'
import { payloadOf } from '@/features/lifecycle/panel/movePayload'
import { moveRefusal } from '@/features/lifecycle/panel/moveRefusals'
import { recordedByStaff } from '@/features/lifecycle/panel/onRecordMoves'
import { caseVisibility } from '@/features/lifecycle/panel/viewableCasePanel'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { hasCaseTable, loadCaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { civilDateSchema } from '@/features/packs/schema/rules'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import { type ActionContext, type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'
import { payloadFailure } from '../applications/[applicationId]/caseMoveRecord'

const BY_LAW = { kind: 'reserved', actor: 'operation_of_law' } as const

function engineOnly(transition: LifecycleTransition): boolean {
  return transition.purpose !== undefined && ENGINE_ONLY_PURPOSES.includes(transition.purpose)
}

export interface CaseMoveInput {
  ref: CaseRef
  transitionKey: string
  expectedRowVersion: number
  values: Record<string, unknown>
  decidedBy: string | null
}

async function located(ctx: ActionContext, input: CaseMoveInput) {
  const hook = CASE_KIND_HOOKS[input.ref.kind]
  if (hook === undefined || !hasCaseTable(input.ref.kind)) return null
  const row = await loadCaseRow(ctx.db, input.ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return { hook, transition: lifecycle.transitions.find((t) => t.key === input.transitionKey) }
}

function refusedSight(seen: 'forbidden' | null): ActionResult {
  return { ok: false, error: errorCopy(seen === 'forbidden' ? 'forbidden' : 'not_found') }
}

export async function recordCaseMove(
  ctx: ActionContext,
  input: CaseMoveInput,
  now: Date,
): Promise<ActionResult> {
  const { db, actor, signal } = ctx
  const { ref } = input
  const visible = await caseVisibility(db, ref, actor, signal)
  if (visible !== 'visible') return refusedSight(visible)
  const found = await located(ctx, input)
  if (found === null) return { ok: false, error: errorCopy('not_found') }
  const { hook, transition } = found
  if (transition === undefined || engineOnly(transition)) {
    return { ok: false, error: errorCopy('invalid_transition') }
  }
  const owned = hook.ownedMoveCopy?.(transition) ?? null
  if (owned !== null) return { ok: false, error: owned }
  const def = STEP_TYPES[transition.action.type]
  const date = civilDateSchema.safeParse(input.values[def.dateKey])
  if (!date.success) return refuseField(def.dateKey, 'Enter a valid date.')
  const effectiveOn = date.data
  const payload = payloadOf(def.fields(transition.action), input.values)
  const chosen = await chosenDecider(
    db,
    { ref, transition, decidedBy: input.decidedBy },
    effectiveOn,
    signal,
  )
  if (chosen === false) return refuseField('decidedBy', 'Choose someone who can decide this step.')
  const moved = await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    await lockParentFirst(tx, ref, transition)
    await lockVestingPartners(tx, ref)
    await lockCaseRow(tx, ref)
    const current = await loadActor(tx, actor.userId, signal)
    const stillVisible =
      current === null ? 'forbidden' : await caseVisibility(tx, ref, current, signal)
    if (stillVisible !== 'visible') return { ok: false as const, error: stillVisible }
    return await runMove(
      tx,
      {
        case: ref,
        transitionKey: transition.key,
        expectedRowVersion: input.expectedRowVersion,
        payload,
        effectiveOn,
        decidedBy: recordedByStaff(transition)
          ? BY_LAW
          : await deciderOfChoice(tx, actor, { transition, payload }, chosen),
        recordedBy: actor,
      },
      signal,
      now,
    )
  })
  if (moved.ok) return { ok: true, message: `${transition.label} recorded.` }
  if (moved.error === 'forbidden' || moved.error === null) return refusedSight(moved.error)
  if (moved.error === 'date_out_of_range') {
    return refuseField(def.dateKey, 'Enter a date within the range shown for this step.')
  }
  if (moved.error === 'payload_invalid') {
    return await payloadFailure(ctx, { ref, transition, payload, effectiveOn }, now)
  }
  const blocked = await blockedMoves(db, ref, actor, signal, now)
  const hints = blocked.find((b) => b.transitionKey === transition.key)
  return { ok: false, error: moveRefusal(moved.error, hints) }
}
