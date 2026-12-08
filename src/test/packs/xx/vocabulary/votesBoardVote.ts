import type { Actor } from '@/features/auth/actor'
import type { ActionResult } from '@/server/actionRunner'
import { at } from '@/test/applicationMoveWorld'
import { postAction } from '@/test/panelForm'
import { ballotLines, landBoardMeeting, VOTE_DAY, type VotesWorld } from './votesWorld'

export interface BoardVote {
  outcome: string
  votes: Readonly<Record<string, string>>
  findings?: string
  conditions?: string
  reasons?: string
}

export async function postBoardVote(
  world: VotesWorld,
  actor: Actor,
  applicationId: string,
  vote: BoardVote,
): Promise<ActionResult> {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    world.db,
    actor,
    recordDecisionWithoutHearingAction,
    {
      applicationId,
      meetingId: await landBoardMeeting(world),
      votedOn: VOTE_DAY,
      outcome: vote.outcome,
      motion: 'Move on the site plan.',
      votes: ballotLines(vote.votes),
      findings: vote.findings ?? 'The plan meets each criterion of the ordinance.',
      ...(vote.conditions === undefined ? {} : { conditions: vote.conditions }),
      ...(vote.reasons === undefined ? {} : { reasons: vote.reasons }),
    },
    at(VOTE_DAY),
  )
}
