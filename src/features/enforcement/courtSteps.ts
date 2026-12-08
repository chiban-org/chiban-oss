import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import {
  COURT_STEP_KINDS,
  documents,
  enforcementOrders,
  JUDGMENT_OUTCOMES,
  orderCourtSteps,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { answerDueOf } from '@/features/enforcement/answers'
import { lockCase } from '@/features/enforcement/cases'
import { type MotionBlock, motionBlocks } from '@/features/enforcement/motionGate'
import { moveOrder, type OrderMove, type OrderRun } from '@/features/enforcement/orderLifecycle'
import { enforcementRulesFor } from '@/features/enforcement/ruleLinks'
import { loadServiceState, orderRule, statusOf } from '@/features/enforcement/service'
import { type StayState, stayFor } from '@/features/enforcement/stay'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { type ClockRule, civilDateSchema } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const CourtStepSchema = z
  .object({
    orderId: z.string().uuid(),
    kind: z.enum(COURT_STEP_KINDS),
    occurredOn: civilDateSchema,
    court: z.string().trim().min(1).max(200),
    docket: z.string().trim().min(1).max(100).optional(),
    documentId: z.string().uuid(),
    judgmentOutcome: z.enum(JUDGMENT_OUTCOMES).optional(),
  })
  .refine((v) => (v.kind === 'judgment') === (v.judgmentOutcome !== undefined))

export type CourtStepError =
  | 'forbidden'
  | 'invalid'
  | 'not_found'
  | 'order_not_issued'
  | 'order_not_active'
  | 'date_before_motion'
  | 'date_in_future'
  | 'court_step_document_required'
  | 'filing_needs_complete_service'
  | 'motion_required'
  | MotionBlock

function firstMotionBlock(input: {
  rule: ReturnType<typeof orderRule>
  status: ReturnType<typeof statusOf>
  state: Awaited<ReturnType<typeof loadServiceState>>
  filedOn: string | null
  stay: StayState
  today: CivilDate
}): MotionBlock | undefined {
  const recipients = input.state.recipients.map((r) => ({
    answerDue: answerDueOf(r.row),
    answeredOn: r.row.answeredOn as CivilDate | null,
    served: input.status.servedOn[r.id] !== undefined,
  }))
  return motionBlocks({
    rule: input.rule,
    status: input.status,
    recipients,
    filedWithClerkOn: input.filedOn as CivilDate | null,
    stay: input.stay,
    today: input.today,
  })[0]
}

async function lockedOrder(tx: Tx, orderId: string) {
  await lockClosuresShared(tx)
  const [seen] = await tx
    .select({ caseId: enforcementOrders.caseId })
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, orderId))
  if (seen === undefined) return undefined
  await lockCase(tx, seen.caseId)
  const [order] = await tx
    .select()
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, orderId))
    .for('update')
  return order
}

function courtMove(value: z.output<typeof CourtStepSchema>): OrderMove {
  const judgment = value.kind === 'judgment'
  return {
    purpose: judgment ? 'enter_judgment' : 'court_filing',
    on: value.occurredOn,
    outcome: judgment ? (value.judgmentOutcome ?? '') : value.kind,
    payload: {
      court: value.court,
      ...(value.docket === undefined ? {} : { docket: value.docket }),
    },
  }
}

async function linkStepMove(
  tx: Tx,
  step: { order: { id: string }; value: z.output<typeof CourtStepSchema>; stepId: string },
  run: OrderRun,
): Promise<Result<void, 'stayed'>> {
  const moved = await moveOrder(tx, step.order.id, courtMove(step.value), run)
  if (!moved.ok && moved.error === 'blocked_by_hold') return err('stayed')
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The court step move was refused', {
      error: moved.error,
    })
  }
  await tx
    .update(orderCourtSteps)
    .set({ caseTransitionId: moved.value.transitionId })
    .where(eq(orderCourtSteps.id, step.stepId))
  return ok(undefined)
}

async function orderRefusal(
  tx: Tx,
  order: typeof enforcementOrders.$inferSelect,
  value: z.output<typeof CourtStepSchema>,
  run: { signal: AbortSignal; now: Date },
): Promise<CourtStepError | null> {
  if (order.state === PRE_FILING_STATE) return 'order_not_issued'
  if (isTerminalCategory(order.stateCategory)) return 'order_not_active'
  if (value.occurredOn > (await townToday(tx, run.now, run.signal))) return 'date_in_future'
  const documented = await validCourtDocument(tx, order.caseId, value.documentId)
  return documented ? null : 'court_step_document_required'
}

async function validCourtDocument(tx: Tx, caseId: string, documentId: string): Promise<boolean> {
  const [doc] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.recordKind, 'enforcement_case'),
        eq(documents.recordId, caseId),
        eq(documents.docKind, 'court_document'),
      ),
    )
  return doc !== undefined
}

function judgmentAppealDue(rule: ClockRule, on: CivilDate, calendar: TownCalendar): SubjectDue {
  return computeSubjectDue(rule, on, { calendar, packVersion: loadPack().version })
}

interface StepContext {
  value: z.output<typeof CourtStepSchema>
  rule: ReturnType<typeof orderRule>
  status: ReturnType<typeof statusOf>
  state: Awaited<ReturnType<typeof loadServiceState>>
  steps: (typeof orderCourtSteps.$inferSelect)[]
  filedOn: string | null
  stay: StayState
}

function stepRefusal(c: StepContext): CourtStepError | null {
  const { value } = c
  if (value.kind !== 'judgment' && c.stay.stayed) return 'stayed'
  if (value.kind === 'filed_with_clerk')
    return c.status.complete ? null : 'filing_needs_complete_service'
  if (value.kind === 'motion_to_enforce') {
    return (
      firstMotionBlock({
        rule: c.rule,
        status: c.status,
        state: c.state,
        filedOn: c.filedOn,
        stay: c.stay,
        today: value.occurredOn,
      }) ?? null
    )
  }
  const motion = c.steps.find((s) => s.kind === 'motion_to_enforce')
  if (motion === undefined) return 'motion_required'
  return value.occurredOn < motion.occurredOn ? 'date_before_motion' : null
}

export async function recordCourtStep(
  db: Db,
  actor: Actor,
  input: z.input<typeof CourtStepSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ stepId: string }, CourtStepError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.record_service', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = CourtStepSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  return await transactionResult<{ stepId: string }, CourtStepError>(db, async (tx) => {
    const order = await lockedOrder(tx, value.orderId)
    if (order === undefined) return err('not_found')
    const unready = await orderRefusal(tx, order, value, { signal, now })
    if (unready !== null) return err(unready)
    const rule = orderRule(order)
    const state = await loadServiceState(tx, order.id, signal)
    const status = statusOf(rule, state)
    const steps = await tx
      .select()
      .from(orderCourtSteps)
      .where(eq(orderCourtSteps.orderId, order.id))
    const filedOn =
      steps
        .filter((s) => s.kind === 'filed_with_clerk')
        .map((s) => s.occurredOn)
        .sort()[0] ?? null
    const stay = await stayFor(tx, order.caseId, value.occurredOn, signal)
    const refusal = stepRefusal({ value, rule, status, state, steps, filedOn, stay })
    if (refusal !== null) return err(refusal)
    const appealDue =
      value.kind === 'judgment'
        ? judgmentAppealDue(
            enforcementRulesFor(rule).judgmentAppeal,
            value.occurredOn,
            await loadTownCalendar(tx, signal),
          )
        : null
    const [row] = await tx
      .insert(orderCourtSteps)
      .values({
        orderId: order.id,
        kind: value.kind,
        occurredOn: value.occurredOn,
        court: value.court,
        docket: value.docket ?? null,
        documentId: value.documentId,
        judgmentOutcome: value.judgmentOutcome ?? null,
        appealDue,
        recordedBy: actor.userId,
      })
      .returning({ id: orderCourtSteps.id })
    const linked = await linkStepMove(
      tx,
      { order, value, stepId: row?.id ?? '' },
      { actor, signal, now },
    )
    if (!linked.ok) return linked
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.court_step',
        entityType: 'enforcement_order',
        entityId: order.id,
        after: { stepId: row?.id, kind: value.kind, occurredOn: value.occurredOn },
      },
      signal,
    )
    return ok({ stepId: row?.id ?? '' })
  })
}
