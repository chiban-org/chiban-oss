import type { Tx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import {
  checkVenue,
  type VoteVenue as RecommendationVenue,
  type VenueError,
} from '@/features/lifecycle/steps/bodyVoteVenue'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'

export type { RecommendationVenue, VenueError }

export async function resolveRecommendationVenue(
  tx: Tx,
  app: ApplicationContext,
  input: { hearingId: string; meetingId?: string; votedOn: CivilDate },
  signal: AbortSignal,
): Promise<Result<RecommendationVenue, VenueError>> {
  return await checkVenue(
    tx,
    app,
    {
      hearing_id: input.hearingId,
      ...(input.meetingId === undefined ? {} : { meeting_id: input.meetingId }),
    },
    input.votedOn,
    signal,
  )
}
