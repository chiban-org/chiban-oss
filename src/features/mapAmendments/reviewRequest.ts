import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import {
  applications,
  clocks,
  documents,
  legislativeReviewRequests,
  type RecommendationRow,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { setSubstep } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { startClocksFor } from '@/features/clocks/startClocks'
import { evidenceOf } from '@/features/documents/evidence'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { type BodyClock, byLawClockOf, reviewRequestOf } from './legislativeActionChecks'
import { latestRecommendation } from './recommendationRows'
import { isDecidingResult } from './recommendationTypes'
import { supersedeFiredOutcome } from './supersede'

export type ReviewRequester = 'aggrieved_person' | 'legislative_body'

export interface ReviewRequestInput {
  applicationId: string
  filedOn: CivilDate
  requestedBy: ReviewRequester
  requesterName: string
  documentId?: string
}

export type ReviewRequestError =
  | 'forbidden'
  | 'not_found'
  | 'no_review_window'
  | 'no_recommendation'
  | 'before_recommendation'
  | 'request_late'
  | 'future_date'
  | 'already_requested'
  | 'appeal_filed'
  | 'approval_fees_paid'
  | 'document_not_found'

async function evidenceOnApplication(
  tx: Tx,
  documentId: string | undefined,
  applicationId: string,
): Promise<boolean> {
  if (documentId === undefined) return true
  const [doc] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.id, documentId), evidenceOf(applicationId)))
  return doc !== undefined
}

interface CheckedRequest {
  app: ApplicationContext
  clock: BodyClock
  recommendation: RecommendationRow
}

async function checkRequest(
  tx: Tx,
  input: ReviewRequestInput,
  signal: AbortSignal,
): Promise<Result<CheckedRequest, ReviewRequestError>> {
  await lockClosuresShared(tx)
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  const clock = await byLawClockOf(tx, input.applicationId, 'commission')
  if (clock === null) return err('no_review_window')
  const recommendation = await latestRecommendation(tx, input.applicationId)
  if (recommendation === null || !isDecidingResult(recommendation.result)) {
    return err('no_recommendation')
  }
  if (input.filedOn < recommendation.votedOn) return err('before_recommendation')
  if (input.filedOn > clock.currentDue) return err('request_late')
  if ((await reviewRequestOf(tx, input.applicationId)) !== null) return err('already_requested')
  if (!(await evidenceOnApplication(tx, input.documentId, input.applicationId))) {
    return err('document_not_found')
  }
  return ok({ app, clock, recommendation })
}

async function reopenForTheBody(
  tx: Tx,
  actor: Actor,
  checked: CheckedRequest,
  input: ReviewRequestInput & { requestId: string },
  signal: AbortSignal,
): Promise<Result<number, ReviewRequestError>> {
  const { clock, app } = checked
  if (clock.status === 'running' || clock.status === 'overdue') {
    await tx
      .update(clocks)
      .set({ status: 'met', metOn: input.filedOn })
      .where(eq(clocks.id, clock.id))
    return ok(app.rowVersion)
  }
  if (clock.status !== 'lapsed') return err('already_requested')
  const superseded = await supersedeFiredOutcome(
    tx,
    actor,
    {
      applicationId: input.applicationId,
      to: 'under_review',
      on: null,
      metOn: input.filedOn,
      reference: { kind: 'legislative_review_request', id: input.requestId },
    },
    signal,
  )
  if (superseded.ok) return ok(superseded.value.rowVersion)
  const error = superseded.error
  if (error === 'appeal_filed' || error === 'approval_fees_paid') return err(error)
  return err('no_review_window')
}

async function writeRequest(
  tx: Tx,
  actor: Actor,
  input: ReviewRequestInput & { requestId: string },
  recommendation: RecommendationRow,
  signal: AbortSignal,
): Promise<void> {
  await tx.insert(legislativeReviewRequests).values({
    id: input.requestId,
    applicationId: input.applicationId,
    recommendationId: recommendation.id,
    filedOn: input.filedOn,
    requestedBy: input.requestedBy,
    requesterName: input.requesterName.trim(),
    documentId: input.documentId ?? null,
    recordedBy: actor.userId,
  })
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'map_amendment.review_requested',
      entityType: 'application',
      entityId: input.applicationId,
      after: { filedOn: input.filedOn, requestedBy: input.requestedBy },
    },
    signal,
  )
}

export async function recordReviewRequest(
  db: Db,
  actor: Actor,
  input: ReviewRequestInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ requestId: string }, ReviewRequestError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.filedOn, now, signal)) return err('future_date')
  return await transactionResult<{ requestId: string }, ReviewRequestError>(db, async (tx) => {
    const checked = await checkRequest(tx, input, signal)
    if (!checked.ok) return checked
    const identified = { ...input, requestId: randomUUID() }
    const reopened = await reopenForTheBody(tx, actor, checked.value, identified, signal)
    if (!reopened.ok) return reopened
    await writeRequest(tx, actor, identified, checked.value.recommendation, signal)
    await setSubstep(
      tx,
      actor,
      {
        applicationId: input.applicationId,
        substep: 'with_legislative_body',
        expectedRowVersion: reopened.value,
      },
      signal,
    )
    await startClocksFor(
      tx,
      input.applicationId,
      'legislative_review_requested',
      checked.value.recommendation.votedOn as CivilDate,
      signal,
    )
    return ok({ requestId: identified.requestId })
  })
}
