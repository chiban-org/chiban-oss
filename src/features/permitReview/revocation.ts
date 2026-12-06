import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, permitReviewHearings, permitReviews } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { TransitionError } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { isIssuedApplication, lockApplicationState } from '@/features/lifecycle/applicationStanding'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { restartAfterReview } from '@/features/permitReview/nextPeriod'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type RevocationError =
  | 'forbidden'
  | 'not_found'
  | 'not_authorized'
  | 'already_acted'
  | 'before_board'
  | 'future_date'
  | 'not_issued'
  | 'transition_forbidden'
  | Exclude<TransitionError, 'forbidden'>

interface Revoking {
  actor: Actor
  review: typeof permitReviews.$inferSelect
  actedOn: CivilDate
  now: Date
}

async function closeAsRevoked(
  tx: Tx,
  { actor, review, actedOn, now }: Revoking,
  signal: AbortSignal,
): Promise<Exclude<RevocationError, 'forbidden'> | null> {
  const [app] = await tx
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, review.applicationId))
  const moved = await moveApplication(
    tx,
    actor,
    {
      applicationId: review.applicationId,
      purpose: 'revoke',
      coreTarget: 'closed',
      expectedRowVersion: app?.rowVersion ?? 0,
      effectiveOn: actedOn,
      closureReason: 'revoked_on_review',
    },
    signal,
    now,
  )
  if (moved.ok) return null
  const error = transitionErrorOf(moved.error)
  return error === 'forbidden' ? 'transition_forbidden' : error
}

export async function recordRevocationDecision(
  db: Db,
  actor: Actor,
  input: { reviewId: string; actedOn: CivilDate; revoke: boolean },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ nextDueOn: CivilDate | null }, RevocationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  return await transactionResult<{ nextDueOn: CivilDate | null }, RevocationError>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const [review] = await tx
        .select()
        .from(permitReviews)
        .where(eq(permitReviews.id, input.reviewId))
        .for('update')
      if (review === undefined) return err('not_found')
      const [hearing] = await tx
        .select()
        .from(permitReviewHearings)
        .where(eq(permitReviewHearings.reviewId, review.id))
        .for('update')
      if (hearing === undefined) return err('not_found')
      if (hearing.authorizesRevocation !== true || hearing.boardDecidedOn === null) {
        return err('not_authorized')
      }
      if (hearing.officialAction !== null) return err('already_acted')
      if (compareCivil(input.actedOn, hearing.boardDecidedOn as CivilDate) < 0) {
        return err('before_board')
      }
      if (compareCivil(input.actedOn, await townToday(tx, now, signal)) > 0)
        return err('future_date')
      const locked = await lockApplicationState(tx, review.applicationId)
      if (
        locked === null ||
        !(await isIssuedApplication(tx, review.applicationId, locked.stateCategory))
      ) {
        return err('not_issued')
      }
      let nextDueOn: CivilDate | null = null
      if (input.revoke) {
        const closed = await closeAsRevoked(
          tx,
          { actor, review, actedOn: input.actedOn, now },
          signal,
        )
        if (closed !== null) return err(closed)
      } else {
        nextDueOn = await restartAfterReview(tx, review, signal)
      }
      await tx
        .update(permitReviewHearings)
        .set({
          officialActedOn: input.actedOn,
          officialAction: input.revoke ? 'revoked' : 'not_revoked',
          updatedAt: now,
        })
        .where(eq(permitReviewHearings.reviewId, review.id))
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: input.revoke ? 'permit_review.revoked' : 'permit_review.not_revoked',
          entityType: 'application',
          entityId: review.applicationId,
          after: { reviewId: review.id, actedOn: input.actedOn },
        },
        signal,
      )
      return ok({ nextDueOn })
    },
  )
}
