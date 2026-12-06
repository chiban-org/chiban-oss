import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  applications,
  projects,
  reviewAssignments,
  reviewComments,
  trcRoutings,
  userRoles,
  users,
} from '@/db/schema'
import { hasFullRecordAccess, isReviewer } from '@/features/access/roles'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { listDocuments } from '@/features/documents/listDocuments'
import type { DocumentListRow } from '@/features/documents/types'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { displayIdsFor } from '@/features/parcels/displayId'

export interface AssignmentView {
  assignmentId: string
  applicationId: string
  number: string
  status: string
  projectTitle: string
  typeLabel: string
  parcelId: string
  parcelDisplayId: string | null
  commentDue: string | null
  applicationClosed: boolean
  comments: ReviewComment[]
  documents: DocumentListRow[]
}

export interface ReviewComment {
  body: string
  createdAt: Date
}

export function reviewOpen(view: AssignmentView): boolean {
  return !view.applicationClosed && view.status !== 'signed_off'
}

export async function getAssignmentView(
  db: DbOrTx,
  actor: Actor,
  assignmentId: string,
  signal: AbortSignal,
): Promise<AssignmentView | null> {
  signal.throwIfAborted()
  if (!isReviewer(actor)) return null
  const [row] = await db
    .select({
      assignmentId: reviewAssignments.id,
      applicationId: reviewAssignments.applicationId,
      number: applications.number,
      status: reviewAssignments.status,
      projectTitle: projects.title,
      parcelId: projects.parcelId,
      commentDue: trcRoutings.commentDue,
      applicationCategory: applications.stateCategory,
    })
    .from(reviewAssignments)
    .innerJoin(applications, eq(applications.id, reviewAssignments.applicationId))
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .leftJoin(trcRoutings, eq(trcRoutings.assignmentId, reviewAssignments.id))
    .where(
      and(
        eq(reviewAssignments.id, assignmentId),
        eq(reviewAssignments.reviewerUserId, actor.userId),
        isNull(reviewAssignments.removedAt),
      ),
    )
  if (row === undefined) return null
  const comments = await db
    .select({ body: reviewComments.body, createdAt: reviewComments.createdAt })
    .from(reviewComments)
    .where(eq(reviewComments.assignmentId, assignmentId))
    .orderBy(asc(reviewComments.createdAt))
  const documents = await listDocuments(
    db,
    actor,
    { record: { kind: 'application', id: row.applicationId }, limit: 100 },
    signal,
  )
  const context = await loadApplicationContext(db, row.applicationId, signal)
  const display = await displayIdsFor(db, [row.parcelId])
  const { applicationCategory, ...fields } = row
  return {
    ...fields,
    applicationClosed: isTerminalCategory(applicationCategory),
    typeLabel: context?.typeBody.label ?? '',
    parcelDisplayId: display.get(row.parcelId) ?? null,
    comments,
    documents: documents.rows,
  }
}

export interface ApplicationReviewer {
  assignmentId: string
  reviewerUserId: string
  name: string
  status: string
}

export async function listApplicationReviewers(
  db: DbOrTx,
  applicationId: string,
): Promise<ApplicationReviewer[]> {
  return await db
    .select({
      assignmentId: reviewAssignments.id,
      reviewerUserId: users.id,
      name: users.displayName,
      status: reviewAssignments.status,
    })
    .from(reviewAssignments)
    .innerJoin(users, eq(users.id, reviewAssignments.reviewerUserId))
    .where(
      and(eq(reviewAssignments.applicationId, applicationId), isNull(reviewAssignments.removedAt)),
    )
    .orderBy(asc(reviewAssignments.assignedAt))
}

export type ReviewerWithComments = ApplicationReviewer & { comments: ReviewComment[] }

export async function withReviewComments(
  db: DbOrTx,
  actor: Actor,
  reviewers: ApplicationReviewer[],
  signal: AbortSignal,
): Promise<ReviewerWithComments[]> {
  signal.throwIfAborted()
  const ids = reviewers.map((r) => r.assignmentId)
  if (!hasFullRecordAccess(actor) || ids.length === 0) {
    return reviewers.map((r) => ({ ...r, comments: [] }))
  }
  const rows = await db
    .select({
      assignmentId: reviewComments.assignmentId,
      body: reviewComments.body,
      createdAt: reviewComments.createdAt,
    })
    .from(reviewComments)
    .where(inArray(reviewComments.assignmentId, ids))
    .orderBy(asc(reviewComments.createdAt), asc(reviewComments.id))
  return reviewers.map((r) => ({
    ...r,
    comments: rows
      .filter((c) => c.assignmentId === r.assignmentId)
      .map(({ body, createdAt }) => ({ body, createdAt })),
  }))
}

export async function listReviewerChoices(db: DbOrTx): Promise<{ id: string; name: string }[]> {
  return await db
    .selectDistinct({ id: users.id, name: users.displayName })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(eq(userRoles.role, 'reviewer'), eq(users.isActive, true)))
    .orderBy(asc(users.displayName))
}
