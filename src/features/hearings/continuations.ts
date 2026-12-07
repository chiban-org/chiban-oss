import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { hearings, noticeSets } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { boardsHearing } from '@/features/hearings/caseHearings'
import { applicationsServedBy, type HearingRow, hearingOwner } from '@/features/hearings/caseOwner'
import { lockHearingAfterOwner } from '@/features/hearings/lockHearing'
import { lockOwnerAfterMembers } from '@/features/hearings/memberLocks'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { deriveCaseNoticeItems } from '@/features/notices/caseNotices'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ContinueError =
  | 'forbidden'
  | 'not_found'
  | 'details_required'
  | 'wrong_board'
  | 'meeting_cancelled'
  | 'not_continuable'
  | 'no_issued_list'
  | 'determination_missing'
  | 'property_location_missing'
  | 'list_out_of_date'
  | 'list_missing_required_recipient'

type Meeting = NonNullable<Awaited<ReturnType<typeof getMeeting>>>

async function boardHears(
  tx: Tx,
  owner: CaseRef,
  members: readonly string[],
  signal: AbortSignal,
): Promise<Set<string> | null> {
  if (owner.kind !== 'application') return await boardsHearing(tx, members, signal)
  const app = await loadApplicationContext(tx, owner.id, signal)
  if (app === null) return null
  return new Set([boardOfApplication(app)].flatMap((b) => (b === null ? [] : [b])))
}

async function inheritedSet(
  tx: Tx,
  input: { owner: CaseRef; hearingId: string; meeting: Meeting; prior: HearingRow },
): Promise<string> {
  const { owner, meeting } = input
  const [set] = await tx
    .insert(noticeSets)
    .values({
      subjectKind: 'hearing',
      subjectId: input.hearingId,
      applicationId: owner.kind === 'application' ? owner.id : null,
      ownerCaseKind: owner.kind,
      ownerCaseId: owner.id,
      anchorDate: meeting.meetingDate,
      inheritedFrom: input.prior.noticeSetId,
    })
    .returning({ id: noticeSets.id })
  return set?.id ?? ''
}

async function derivedSet(
  tx: Tx,
  input: { owner: CaseRef; members: readonly string[]; hearingId: string; meeting: Meeting },
  signal: AbortSignal,
) {
  const { owner, members, hearingId, meeting } = input
  const common = {
    subjectKind: 'hearing',
    subjectId: hearingId,
    anchorDate: meeting.meetingDate as CivilDate,
    stage: 'before_hearing' as const,
  }
  if (owner.kind === 'application') {
    return await deriveNoticeItems(tx, { ...common, applicationId: owner.id }, signal)
  }
  return await deriveCaseNoticeItems(tx, { ...common, owner, applicationIds: members }, signal)
}

async function lockMembersOfHearing(tx: Tx, hearingId: string): Promise<void> {
  const [row] = await tx
    .select({ caseKind: hearings.caseKind, caseId: hearings.caseId })
    .from(hearings)
    .where(eq(hearings.id, hearingId))
  if (row?.caseKind === 'project_case') await lockOwnerAfterMembers(tx, hearingOwner(row))
}

export async function continueHearing(
  db: Db,
  actor: Actor,
  input: {
    hearingId: string
    toMeetingId: string
    announcedAtMeeting: boolean
    announcedDetails?: string
  },
  signal: AbortSignal,
): Promise<Result<{ hearingId: string }, ContinueError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const details = input.announcedDetails?.trim() ?? ''
  if (input.announcedAtMeeting && details === '') return err('details_required')
  return await transactionResult<{ hearingId: string }, ContinueError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await lockMembersOfHearing(tx, input.hearingId)
    const prior = await lockHearingAfterOwner(tx, input.hearingId)
    if (prior === null) return err('not_found')
    if (prior.status !== 'scheduled') return err('not_continuable')
    const owner = hearingOwner(prior)
    const members = await applicationsServedBy(tx, owner)
    const boards = await boardHears(tx, owner, members, signal)
    if (boards === null || members.length === 0) return err('not_found')
    const meeting = await getMeeting(tx, input.toMeetingId, signal)
    if (meeting === null) return err('not_found')
    if (!boards.has(meeting.boardKind)) return err('wrong_board')
    if (meeting.status === 'cancelled') return err('meeting_cancelled')
    const hearingId = randomUUID()
    let noticeSetId: string
    if (input.announcedAtMeeting) {
      noticeSetId = await inheritedSet(tx, { owner, hearingId, meeting, prior })
    } else {
      const derived = await derivedSet(tx, { owner, members, hearingId, meeting }, signal)
      if (!derived.ok) return err(derived.error)
      noticeSetId = derived.value.setId
    }
    await tx.update(hearings).set({ status: 'continued' }).where(eq(hearings.id, prior.id))
    await tx.insert(hearings).values({
      id: hearingId,
      caseKind: owner.kind,
      caseId: owner.id,
      applicationId: prior.applicationId,
      meetingId: meeting.id,
      kind: prior.kind,
      continuedFrom: prior.id,
      continuationAnnounced: input.announcedAtMeeting,
      announcedDetails: input.announcedAtMeeting ? details : null,
      noticeSetId,
      properlyNoticedAt: input.announcedAtMeeting ? prior.properlyNoticedAt : null,
      properlyNoticedBy: input.announcedAtMeeting ? prior.properlyNoticedBy : null,
      createdBy: actor.userId,
    })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'hearing.continue',
        entityType: owner.kind,
        entityId: owner.id,
        after: {
          from: prior.id,
          to: hearingId,
          announced: input.announcedAtMeeting,
          meetingId: meeting.id,
        },
      },
      signal,
    )
    return ok({ hearingId })
  })
}
