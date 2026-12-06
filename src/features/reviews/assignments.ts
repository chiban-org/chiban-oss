import { and, eq, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, reviewAssignments, reviewComments, userRoles, users } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { activeMembershipOn, isBoardMember } from '@/features/access/predicates'
import { isReviewer } from '@/features/access/roles'
import { mayActAsPlumbingOwnerOf } from '@/features/applications/plumbingOwner'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { queueNotification } from '@/features/notifications/queue'
import { err, ok, type Result } from '@/types/result'

async function mayAssignOn(
  db: DbOrTx,
  actor: Actor,
  applicationOf: () => Promise<string | undefined>,
  signal: AbortSignal,
): Promise<boolean> {
  if ((await requireCapability(db, actor.userId, 'review.assign', signal)).ok) return true
  const applicationId = await applicationOf()
  return (
    applicationId !== undefined && (await mayActAsPlumbingOwnerOf(db, actor, applicationId, signal))
  )
}

async function assignmentApplication(
  db: DbOrTx,
  assignmentId: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ applicationId: reviewAssignments.applicationId })
    .from(reviewAssignments)
    .where(eq(reviewAssignments.id, assignmentId))
  return row?.applicationId
}

async function isActiveReviewer(db: DbOrTx, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(eq(users.id, userId), eq(users.isActive, true), eq(userRoles.role, 'reviewer')))
    .limit(1)
  return rows.length > 0
}

export async function assignReviewer(
  db: DbOrTx,
  actor: Actor,
  input: { applicationId: string; reviewerUserId: string },
  signal: AbortSignal,
): Promise<
  Result<
    { assignmentId: string; alreadyAssigned: boolean },
    'forbidden' | 'not_a_reviewer' | 'not_found'
  >
> {
  signal.throwIfAborted()
  const applicationOf = () => Promise.resolve(input.applicationId)
  if (!(await mayAssignOn(db, actor, applicationOf, signal))) return err('forbidden')
  if (!(await isActiveReviewer(db, input.reviewerUserId))) return err('not_a_reviewer')
  const [app] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
  if (app === undefined) return err('not_found')
  return await transactionResult<
    { assignmentId: string; alreadyAssigned: boolean },
    'forbidden' | 'not_a_reviewer' | 'not_found'
  >(db, async (tx) => {
    const inserted = await tx
      .insert(reviewAssignments)
      .values({
        applicationId: input.applicationId,
        reviewerUserId: input.reviewerUserId,
        assignedBy: actor.userId,
      })
      .onConflictDoNothing()
      .returning({ id: reviewAssignments.id })
    const created = inserted[0]
    if (created === undefined) {
      const [active] = await tx
        .select({ id: reviewAssignments.id })
        .from(reviewAssignments)
        .where(
          and(
            eq(reviewAssignments.applicationId, input.applicationId),
            eq(reviewAssignments.reviewerUserId, input.reviewerUserId),
            isNull(reviewAssignments.removedAt),
          ),
        )
      return ok({ assignmentId: active?.id ?? '', alreadyAssigned: true })
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'review.assign',
        entityType: 'application',
        entityId: input.applicationId,
        after: { reviewerUserId: input.reviewerUserId, assignmentId: created.id },
      },
      signal,
    )
    await queueNotification(
      tx,
      {
        event: 'review_assigned',
        applicationId: input.applicationId,
        recipientUserIds: [input.reviewerUserId],
        discriminator: created.id,
        extra: { assignmentId: created.id },
      },
      signal,
    )
    return ok({ assignmentId: created.id, alreadyAssigned: false })
  })
}

export async function removeReviewer(
  db: DbOrTx,
  actor: Actor,
  input: { assignmentId: string },
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'not_found'>> {
  signal.throwIfAborted()
  const applicationOf = () => assignmentApplication(db, input.assignmentId)
  if (!(await mayAssignOn(db, actor, applicationOf, signal))) return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const removed = await tx
      .update(reviewAssignments)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(reviewAssignments.id, input.assignmentId),
          isNull(reviewAssignments.removedAt),
          isNotNull(reviewAssignments.reviewerUserId),
        ),
      )
      .returning({
        applicationId: reviewAssignments.applicationId,
        reviewerUserId: reviewAssignments.reviewerUserId,
      })
    const row = removed[0]
    if (row === undefined) return err('not_found')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'review.unassign',
        entityType: 'application',
        entityId: row.applicationId,
        after: { reviewerUserId: row.reviewerUserId, assignmentId: input.assignmentId },
      },
      signal,
    )
    return ok(undefined)
  })
}

export type ReviewLockError = 'forbidden' | 'already_signed_off' | 'application_closed'

interface OwnAssignment {
  id: string
  applicationId: string
  boardId: string | null
}

function assignedTo(actor: Actor): SQL | undefined {
  const ways: SQL[] = []
  if (isReviewer(actor)) ways.push(eq(reviewAssignments.reviewerUserId, actor.userId))
  if (isBoardMember(actor)) {
    ways.push(
      sql`(${reviewAssignments.boardId} is not null and ${activeMembershipOn(actor.userId, sql`${reviewAssignments.boardId}`)})`,
    )
  }
  if (ways.length === 0) return undefined
  return ways.length === 1 ? ways[0] : sql`(${sql.join(ways, sql` or `)})`
}

function ownActive(actor: Actor, assignmentId: string) {
  return and(
    eq(reviewAssignments.id, assignmentId),
    assignedTo(actor),
    isNull(reviewAssignments.removedAt),
  )
}

async function lockOpenAssignment(
  tx: Tx,
  actor: Actor,
  assignmentId: string,
): Promise<Result<OwnAssignment, ReviewLockError>> {
  if (assignedTo(actor) === undefined) return err('forbidden')
  const [owned] = await tx
    .select({ applicationId: reviewAssignments.applicationId, boardId: reviewAssignments.boardId })
    .from(reviewAssignments)
    .where(ownActive(actor, assignmentId))
  if (owned === undefined) return err('forbidden')
  const [app] = await tx
    .select({ stateCategory: applications.stateCategory })
    .from(applications)
    .where(eq(applications.id, owned.applicationId))
    .for('update')
  const [row] = await tx
    .select({ status: reviewAssignments.status })
    .from(reviewAssignments)
    .where(ownActive(actor, assignmentId))
    .for('update')
  if (app === undefined || row === undefined) return err('forbidden')
  if (isTerminalCategory(app.stateCategory)) return err('application_closed')
  if (row.status === 'signed_off') return err('already_signed_off')
  return ok({ id: assignmentId, applicationId: owned.applicationId, boardId: owned.boardId })
}

export async function addReviewComment(
  db: DbOrTx,
  actor: Actor,
  input: { assignmentId: string; body: string },
  signal: AbortSignal,
): Promise<Result<void, ReviewLockError>> {
  signal.throwIfAborted()
  return await transactionResult(db, async (tx) => {
    const open = await lockOpenAssignment(tx, actor, input.assignmentId)
    if (!open.ok) return open
    const mine = open.value
    await tx
      .insert(reviewComments)
      .values({ assignmentId: mine.id, authorUserId: actor.userId, body: input.body })
    await tx
      .update(reviewAssignments)
      .set({ status: 'commented' })
      .where(and(eq(reviewAssignments.id, mine.id), eq(reviewAssignments.status, 'pending')))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: mine.boardId === null ? 'review.comment' : 'review.board_comment',
        entityType: 'application',
        entityId: mine.applicationId,
        after: {
          assignmentId: mine.id,
          ...(mine.boardId === null ? {} : { boardId: mine.boardId }),
        },
      },
      signal,
    )
    return ok(undefined)
  })
}

export async function signOffReview(
  db: DbOrTx,
  actor: Actor,
  input: { assignmentId: string },
  signal: AbortSignal,
): Promise<Result<void, ReviewLockError>> {
  signal.throwIfAborted()
  return await transactionResult(db, async (tx) => {
    const open = await lockOpenAssignment(tx, actor, input.assignmentId)
    if (!open.ok) return open
    const mine = open.value
    if (mine.boardId !== null) return err('forbidden')
    await tx
      .update(reviewAssignments)
      .set({ status: 'signed_off', signedOffAt: new Date() })
      .where(eq(reviewAssignments.id, mine.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'review.sign_off',
        entityType: 'application',
        entityId: mine.applicationId,
        after: { assignmentId: mine.id },
      },
      signal,
    )
    return ok(undefined)
  })
}
