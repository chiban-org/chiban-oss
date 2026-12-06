import { loadApplicationContext } from '@/features/applications/context'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { AcceptanceError } from '@/features/lifecycle/kinds/acceptance'
import { acceptApplication } from '@/features/lifecycle/kinds/acceptance'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { deciderFor } from '@/features/lifecycle/panel/moveDecider'
import { decidersFor } from '@/features/lifecycle/panel/moveDeciders'
import { type OwnedMove, ownedMoveOf } from '@/features/lifecycle/panel/moveOwners'
import { payloadOf } from '@/features/lifecycle/panel/movePayload'
import { moveRefusal } from '@/features/lifecycle/panel/moveRefusals'
import { routedElsewhere } from '@/features/lifecycle/panel/moveRoutes'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { civilDateSchema } from '@/features/packs/schema/rules'
import { type ActionContext, type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'
import type { CivilDate } from '@/types/civilDate'
import { blockedGateCopy } from './actionInput'
import { recordOwnedMove } from './ownedPanelMoves'

export interface PanelMoveInput {
  applicationId: string
  transitionKey: string
  expectedRowVersion: number
  values: Record<string, unknown>
  decidedBy: string | null
}

const NOT_WAITING = 'The application is not waiting for this step.'
const FUTURE = 'Enter a date that is today or earlier.'

function acceptanceFailure(error: AcceptanceError, dateKey: string): ActionResult {
  if (typeof error === 'object') return { ok: false, error: blockedGateCopy(error.gateBlocked) }
  if (error === 'invalid_state') return { ok: false, error: NOT_WAITING }
  if (error === 'future_date') return refuseField(dateKey, FUTURE)
  if (error === 'before_receipt') return refuseField(dateKey, errorCopy(error))
  return { ok: false, error: errorCopy(error) }
}

export async function recordPanelMove(
  ctx: ActionContext,
  input: PanelMoveInput,
  now: Date,
): Promise<ActionResult> {
  const { db, actor, signal } = ctx
  const ref = { kind: 'application', id: input.applicationId } as const
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return { ok: false, error: errorCopy('not_found') }
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = lifecycle.transitions.find((t) => t.key === input.transitionKey)
  if (transition === undefined) return { ok: false, error: errorCopy('invalid_transition') }
  const routed = await routeOf(ctx, input.applicationId, transition)
  if (routed !== null) return { ok: false, error: routed }
  const def = STEP_TYPES[transition.action.type]
  const action = transition.action as StepAction
  const date = civilDateSchema.safeParse(input.values[def.dateKey])
  if (!date.success) return refuseField(def.dateKey, 'Enter a valid date.')
  const effectiveOn = date.data
  if (transition.action.type === 'completeness') {
    return await recordAcceptance(ctx, input, { transition, completedOn: effectiveOn, now })
  }
  const payload = payloadOf(def.fields(action), input.values)
  const chosen = await chosenDecider(ctx, ref.id, transition, input.decidedBy, effectiveOn)
  if (chosen === false) return refuseField('decidedBy', 'Choose someone who can decide this step.')
  const owner = await ownerOf(ctx, input, transition)
  if (owner !== null) {
    return await recordOwnedMove(
      ctx,
      {
        owner,
        applicationId: input.applicationId,
        expectedRowVersion: input.expectedRowVersion,
        effectiveOn,
        note: typeof input.values.note === 'string' ? input.values.note : '',
        decidedBy: chosen === null ? undefined : { kind: 'person', userId: chosen },
        reasons: async () =>
          (await blockedMoves(db, ref, actor, signal, now)).find(
            (b) => b.transitionKey === transition.key,
          )?.reasons ?? [],
      },
      now,
    )
  }
  const moved = await db.transaction(
    async (tx) =>
      await runMove(
        tx,
        {
          case: ref,
          transitionKey: transition.key,
          expectedRowVersion: input.expectedRowVersion,
          payload,
          effectiveOn,
          decidedBy: await deciderFor(tx, actor, transition, payload, chosen ?? undefined),
          recordedBy: actor,
        },
        signal,
        now,
      ),
  )
  if (moved.ok) return { ok: true, message: `${transition.label} recorded.` }
  if (moved.error === 'date_out_of_range') {
    return refuseField(def.dateKey, 'Enter a date within the range shown for this step.')
  }
  if (moved.error === 'payload_invalid') {
    return await payloadFailure(ctx, { ref, transition, payload, effectiveOn }, now)
  }
  const blocked = await blockedMoves(db, ref, actor, signal, now)
  const reasons = blocked.find((b) => b.transitionKey === transition.key)?.reasons ?? []
  return { ok: false, error: moveRefusal(moved.error, reasons) }
}

async function recordAcceptance(
  ctx: ActionContext,
  input: PanelMoveInput,
  accepting: { transition: LifecycleTransition; completedOn: CivilDate; now: Date },
): Promise<ActionResult> {
  const { transition, completedOn, now } = accepting
  const { db, actor, signal } = ctx
  const accepted = await db.transaction((tx) =>
    acceptApplication(
      tx,
      actor,
      {
        applicationId: input.applicationId,
        completedOn,
        expectedRowVersion: input.expectedRowVersion,
      },
      signal,
      now,
    ),
  )
  const dateKey = STEP_TYPES[transition.action.type].dateKey
  return accepted.ok
    ? { ok: true, message: `${transition.label} recorded.` }
    : acceptanceFailure(accepted.error, dateKey)
}

async function routeOf(
  ctx: ActionContext,
  applicationId: string,
  transition: LifecycleTransition,
): Promise<string | null> {
  const app = await loadApplicationContext(ctx.db, applicationId, ctx.signal)
  return app === null ? null : routedElsewhere(transition, app)
}

async function ownerOf(
  ctx: ActionContext,
  input: PanelMoveInput,
  transition: LifecycleTransition,
): Promise<OwnedMove | null> {
  const app = await loadApplicationContext(ctx.db, input.applicationId, ctx.signal)
  const outcome = typeof input.values.outcome === 'string' ? input.values.outcome : null
  return app === null ? null : ownedMoveOf(transition, app, outcome)
}

async function chosenDecider(
  ctx: ActionContext,
  applicationId: string,
  transition: LifecycleTransition,
  decidedBy: string | null,
  decidedOn: CivilDate,
): Promise<string | false | null> {
  if (decidedBy === null) return null
  const app = await loadApplicationContext(ctx.db, applicationId, ctx.signal)
  if (app === null) return false
  const deciders = await decidersFor(ctx.db, app, transition, decidedOn, ctx.signal)
  return deciders.some((d) => d.userId === decidedBy) ? decidedBy : false
}

interface Attempt {
  ref: CaseRef
  transition: LifecycleTransition
  payload: Record<string, unknown>
  effectiveOn: CivilDate
}

const CHECK_FORM = 'Check the form fields and try again.'

async function payloadFailure(
  ctx: ActionContext,
  attempt: Attempt,
  now: Date,
): Promise<ActionResult> {
  const { ref, transition, payload, effectiveOn } = attempt
  const def = STEP_TYPES[transition.action.type]
  const action = transition.action as StepAction
  const parsed = def.payloadSchema(action).safeParse(payload)
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.path[0]
    if (typeof key !== 'string') return { ok: false, error: CHECK_FORM }
    const label = def.fields(action).find((f) => f.key === key)?.label ?? key.replaceAll('_', ' ')
    return refuseField(key, `Enter ${label.toLowerCase()}.`)
  }
  const problem = await ctx.db.transaction(
    async (tx) =>
      await def.problem?.(
        tx,
        { case: ref, transition, effectiveOn, signal: ctx.signal, now },
        parsed.data as Record<string, unknown>,
      ),
  )
  return { ok: false, error: typeof problem === 'string' ? moveProblemCopy(problem) : CHECK_FORM }
}
