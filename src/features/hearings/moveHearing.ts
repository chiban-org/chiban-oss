import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { hearings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { getMeeting } from '@/features/boards/meetings'
import { hearingApplicationId } from '@/features/hearings/hearingApplication'
import { lockHearingAfterOwner } from '@/features/hearings/lockHearing'
import { carryProofs } from '@/features/notices/carryProofs'
import { type DeriveError, deriveNoticeItems } from '@/features/notices/deriveItems'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type MoveHearingError =
  | 'forbidden'
  | 'not_found'
  | 'not_scheduled'
  | 'wrong_board'
  | 'meeting_cancelled'
  | 'same_date'
  | 'not_map_amendment'
  | DeriveError

export async function moveHearing(
  db: Db,
  actor: Actor,
  input: { hearingId: string; toMeetingId: string },
  signal: AbortSignal,
): Promise<Result<{ noticeSetId: string }, MoveHearingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<{ noticeSetId: string }, MoveHearingError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const hearing = await lockHearingAfterOwner(tx, input.hearingId)
    if (hearing === null) return err('not_found')
    if (hearing.status !== 'scheduled') return err('not_scheduled')
    if (hearing.caseKind !== 'application') return err('not_map_amendment')
    const app = await loadApplicationContext(tx, hearingApplicationId(hearing), signal)
    const from = await getMeeting(tx, hearing.meetingId, signal)
    const to = await getMeeting(tx, input.toMeetingId, signal)
    if (app === null || from === null || to === null) return err('not_found')
    if (legislativeBoardOf(app) === null) return err('not_map_amendment')
    if (to.boardKind !== boardOfApplication(app)) return err('wrong_board')
    if (to.status === 'cancelled') return err('meeting_cancelled')
    if (to.meetingDate === from.meetingDate) return err('same_date')
    const derived = await deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: hearing.id,
        applicationId: app.id,
        anchorDate: to.meetingDate as CivilDate,
        stage: 'before_hearing',
      },
      signal,
    )
    if (!derived.ok) return derived
    await carryProofs(tx, {
      fromSetId: hearing.noticeSetId,
      toSetId: derived.value.setId,
      actorUserId: actor.userId,
    })
    await tx
      .update(hearings)
      .set({
        meetingId: to.id,
        noticeSetId: derived.value.setId,
        properlyNoticedAt: null,
        properlyNoticedBy: null,
      })
      .where(eq(hearings.id, hearing.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'hearing.move',
        entityType: 'application',
        entityId: app.id,
        before: { meetingId: from.id, noticeSetId: hearing.noticeSetId },
        after: { meetingId: to.id, noticeSetId: derived.value.setId },
      },
      signal,
    )
    return ok({ noticeSetId: derived.value.setId })
  })
}
