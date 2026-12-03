import { and, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { hearings } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type VenueError = 'hearing_not_held' | 'before_meeting' | 'not_found' | 'vote_not_at_meeting'

export interface RecommendationVenue {
  hearingId: string
  meetingId: string
}

export async function resolveRecommendationVenue(
  tx: Tx,
  app: ApplicationContext,
  input: { hearingId: string; meetingId?: string; votedOn: CivilDate },
  signal: AbortSignal,
): Promise<Result<RecommendationVenue, VenueError>> {
  const [hearing] = await tx
    .select()
    .from(hearings)
    .where(and(eq(hearings.id, input.hearingId), eq(hearings.applicationId, app.id)))
  if (hearing === undefined || hearing.status !== 'held' || hearing.heldOn === null) {
    return err('hearing_not_held')
  }
  if (input.votedOn < hearing.heldOn) return err('before_meeting')
  if (input.meetingId === undefined) {
    if (input.votedOn !== hearing.heldOn) return err('vote_not_at_meeting')
    return ok({ hearingId: hearing.id, meetingId: hearing.meetingId })
  }
  const meeting = await getMeeting(tx, input.meetingId, signal)
  if (
    meeting === null ||
    meeting.boardKind !== boardOfApplication(app) ||
    meeting.status === 'cancelled'
  ) {
    return err('not_found')
  }
  if (meeting.meetingDate < hearing.heldOn) return err('before_meeting')
  if (meeting.meetingDate !== input.votedOn) return err('vote_not_at_meeting')
  return ok({ hearingId: hearing.id, meetingId: meeting.id })
}
