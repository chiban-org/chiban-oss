import { and, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { hearings } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { servesApplication } from '@/features/hearings/caseOwner'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type VenueError = 'hearing_not_held' | 'before_meeting' | 'not_found' | 'vote_not_at_meeting'

export interface VoteVenue {
  hearingId: string
  meetingId: string
}

export async function checkVenue(
  tx: Tx,
  app: ApplicationContext,
  payload: { hearing_id: string; meeting_id?: string },
  votedOn: CivilDate,
  signal: AbortSignal,
): Promise<Result<VoteVenue, VenueError>> {
  const [hearing] = await tx
    .select()
    .from(hearings)
    .where(and(eq(hearings.id, payload.hearing_id), await servesApplication(tx, app.id)))
  if (hearing === undefined || hearing.status !== 'held' || hearing.heldOn === null) {
    return err('hearing_not_held')
  }
  if (votedOn < hearing.heldOn) return err('before_meeting')
  if (payload.meeting_id === undefined) {
    if (votedOn !== hearing.heldOn) return err('vote_not_at_meeting')
    return ok({ hearingId: hearing.id, meetingId: hearing.meetingId })
  }
  const meeting = await getMeeting(tx, payload.meeting_id, signal)
  if (
    meeting === null ||
    meeting.boardKind !== boardOfApplication(app) ||
    meeting.status === 'cancelled'
  ) {
    return err('not_found')
  }
  if (meeting.meetingDate < hearing.heldOn) return err('before_meeting')
  if (meeting.meetingDate !== votedOn) return err('vote_not_at_meeting')
  return ok({ hearingId: hearing.id, meetingId: meeting.id })
}
