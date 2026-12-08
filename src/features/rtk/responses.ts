import { count, eq } from 'drizzle-orm'
import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import {
  RTK_DENIAL_REASONS,
  RTK_RESPONSE_KINDS,
  rtkReleases,
  rtkRequests,
  rtkTimeStatements,
  rtkWithholdings,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import {
  computeSubjectDue,
  type SubjectDue,
  type SubjectDueContext,
} from '@/features/clocks/subjectDue'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import { civilDateSchema } from '@/features/packs/schema'
import { acknowledgementEnabled } from '@/features/packs/vocabulary'
import { rtkDueContext } from '@/features/rtk/dueContext'
import { moveRequest, offersMove } from '@/features/rtk/recordsMove'
import type { RecordsKindInput } from '@/features/rtk/recordsMoveEffects'
import { fileRequestLetter } from '@/features/rtk/requestLetter'
import { isAcknowledgedOnly } from '@/features/rtk/requestStatus'
import { residencyDenialAllowed } from '@/features/rtk/residency'
import type { ObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const ResponseSchema = z.object({
  requestId: z.string().uuid(),
  kind: z.enum(RTK_RESPONSE_KINDS),
  respondedOn: civilDateSchema,
  websiteUrl: z.string().trim().url().max(500).optional(),
  clarification: z.string().trim().min(1).max(2000).optional(),
  denialReason: z.enum(RTK_DENIAL_REASONS).optional(),
  timeStatement: z
    .object({
      statedDate: civilDateSchema,
      delayReason: z.string().trim().min(1).max(2000),
      inspectionPlace: z.string().trim().min(1).max(500).optional(),
      inspectionTime: z.string().trim().min(1).max(500).optional(),
      costEstimate: z
        .array(
          z.object({ label: z.string().trim().min(1).max(200), cents: z.number().int().min(0) }),
        )
        .max(20),
    })
    .optional(),
})

export type FirstResponseError =
  | 'forbidden'
  | 'invalid'
  | 'not_found'
  | 'future_date'
  | 'before_received'
  | 'before_acknowledged'
  | 'already_responded'
  | 'acknowledgement_unavailable'
  | 'withholding_required'
  | 'stated_date_required'
  | 'website_url_required'
  | 'release_required'
  | 'residency_denial_unavailable'
  | 'inspection_details_required'

function statedTimeRule() {
  const rule = ruleByKey(loadPack(), packRoles().rules.rtkStatedTime)
  if (rule.kind !== 'clock')
    throw new AppError(ErrorIds.RTK_INVARIANT, 'The stated time rule is not a clock', {
      key: rule.key,
    })
  return rule
}

export function statedDueFor(
  respondedOn: CivilDate,
  statedDate: CivilDate,
  ctx: SubjectDueContext,
): SubjectDue {
  return computeSubjectDue(statedTimeRule(), respondedOn, ctx, {
    statedDue: statedDate,
  })
}

async function countFor(
  tx: Tx,
  table: typeof rtkReleases | typeof rtkWithholdings,
  requestId: string,
): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(table).where(eq(table.requestId, requestId))
  return row?.n ?? 0
}

function acknowledgedAfter(request: typeof rtkRequests.$inferSelect, on: CivilDate): boolean {
  const acknowledgedOn = request.acknowledgedOn as CivilDate | null
  return acknowledgedOn !== null && daysBetween(acknowledgedOn, on) < 0
}

async function deniedPrecondition(
  tx: Tx,
  request: typeof rtkRequests.$inferSelect,
  value: z.output<typeof ResponseSchema>,
  signal: AbortSignal,
): Promise<FirstResponseError | null> {
  if (value.denialReason === 'not_a_resident') {
    return residencyDenialAllowed(request) ? null : 'residency_denial_unavailable'
  }
  return (await countFor(tx, rtkWithholdings, request.id)) === 0 ? 'withholding_required' : null
}

function inspectionPrecondition(
  statement: NonNullable<z.output<typeof ResponseSchema>['timeStatement']>,
): FirstResponseError | null {
  if (activePack().recordsRequests.delayInspection === null) return null
  return statement.inspectionPlace === undefined || statement.inspectionTime === undefined
    ? 'inspection_details_required'
    : null
}

async function kindPrecondition(
  tx: Tx,
  request: typeof rtkRequests.$inferSelect,
  value: z.output<typeof ResponseSchema>,
  signal: AbortSignal,
): Promise<FirstResponseError | null> {
  const requestId = request.id
  switch (value.kind) {
    case 'acknowledged':
      return null
    case 'made_available':
      return (await countFor(tx, rtkReleases, requestId)) === 0 ? 'release_required' : null
    case 'website_reference':
      return value.websiteUrl === undefined ? 'website_url_required' : null
    case 'denied':
      return await deniedPrecondition(tx, request, value, signal)
    case 'time_statement': {
      const statement = value.timeStatement
      const valid =
        statement !== undefined && daysBetween(value.respondedOn, statement.statedDate) >= 0
      if (!valid) return 'stated_date_required'
      return inspectionPrecondition(statement)
    }
  }
}

type ResponseInput = z.output<typeof ResponseSchema>

function responseColumns(
  value: ResponseInput,
  request: typeof rtkRequests.$inferSelect,
  followUp: boolean,
  statedDue: SubjectDue | null,
) {
  return {
    firstResponseOn: followUp ? request.firstResponseOn : value.respondedOn,
    ...(followUp ? { followUpOn: value.respondedOn } : {}),
    firstResponseKind: value.kind,
    ...(value.kind === 'denied' && value.denialReason !== undefined
      ? { denialReason: value.denialReason }
      : {}),
    firstResponseUrl: value.kind === 'website_reference' ? (value.websiteUrl ?? null) : null,
    ...(value.kind === 'acknowledged'
      ? { acknowledgedOn: value.respondedOn, clarificationQuestion: value.clarification ?? null }
      : {}),
    statedDue,
    openDueOn: statedDue === null ? null : statedDue.due,
  }
}

async function timeStatementOf(
  tx: Tx,
  value: ResponseInput,
  signal: AbortSignal,
): Promise<{ statedDue: SubjectDue; kindInput: RecordsKindInput } | null> {
  const statement = value.timeStatement
  if (value.kind !== 'time_statement' || statement === undefined) return null
  const inspectionCovered = activePack().recordsRequests.delayInspection !== null
  const statedDue = statedDueFor(
    value.respondedOn,
    statement.statedDate,
    await rtkDueContext(tx, signal),
  )
  const timeStatement = {
    statedDate: statement.statedDate,
    delayReason: statement.delayReason,
    inspectionPlace: inspectionCovered ? (statement.inspectionPlace ?? null) : null,
    inspectionTime: inspectionCovered ? (statement.inspectionTime ?? null) : null,
    costEstimate: statement.costEstimate,
  }
  return { statedDue, kindInput: { timeStatement } }
}

export async function recordFirstResponse(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: z.input<typeof ResponseSchema>,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ letterDocumentId: string }, FirstResponseError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'rtk.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const parsed = ResponseSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  if (value.kind !== 'acknowledged' && value.clarification !== undefined) return err('invalid')
  if (value.kind === 'acknowledged' && !acknowledgementEnabled()) {
    return err('acknowledgement_unavailable')
  }
  return await transactionResult<{ letterDocumentId: string }, FirstResponseError>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const [request] = await tx
        .select()
        .from(rtkRequests)
        .where(eq(rtkRequests.id, value.requestId))
        .for('update')
      if (request === undefined) return err('not_found')
      const followUp = isAcknowledgedOnly(request)
      const respond = { purpose: 'respond' as const, outcome: value.kind }
      const offered = await offersMove(tx, request.id, respond, signal)
      if (!offered || (request.firstResponseOn !== null && !followUp)) {
        return err('already_responded')
      }
      const today = await townToday(tx, now, signal)
      if (daysBetween(today, value.respondedOn) > 0) return err('future_date')
      if (daysBetween(request.receivedOn as CivilDate, value.respondedOn) < 0) {
        return err('before_received')
      }
      if (followUp && acknowledgedAfter(request, value.respondedOn)) {
        return err('before_acknowledged')
      }
      const refused = await kindPrecondition(tx, request, value, signal)
      if (refused !== null) return err(refused)
      const stated = await timeStatementOf(tx, value, signal)
      await moveRequest(
        tx,
        actor,
        {
          requestId: request.id,
          ...respond,
          effectiveOn: value.respondedOn,
          ...(stated === null ? {} : { kindInput: stated.kindInput }),
        },
        { signal, now },
      )
      await tx
        .update(rtkRequests)
        .set(responseColumns(value, request, followUp, stated?.statedDue ?? null))
        .where(eq(rtkRequests.id, request.id))
      const letterDocumentId = await fileRequestLetter(
        tx,
        { store, actor, signal, now },
        {
          requestId: request.id,
          title: `Response to request ${request.number}`,
          filename: `${request.number}-response.pdf`,
          occasion: 'response',
        },
      )
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'rtk.first_response',
          entityType: 'rtk_request',
          entityId: request.id,
          after: { kind: value.kind, respondedOn: value.respondedOn },
        },
        signal,
      )
      return ok({ letterDocumentId })
    },
  )
}
