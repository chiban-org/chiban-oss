import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { votingProblem } from '@/features/lifecycle/steps/bodyVoteRules'
import type { LifecycleTransition } from '@/features/packs/schema'

export interface NodeVotes {
  for: number
  against: number
  abstain: number
  recused: number
}

export const APPEAL_VOTE_ERRORS = [
  'votes_required',
  'votes_tied',
  'motion_failed',
  'votes_inconsistent',
] as const

export type AppealVoteError = (typeof APPEAL_VOTE_ERRORS)[number]

const VOTES_REQUIRED_COPY = 'Enter how many members voted for and against.'
const FIRST_VOTE = { override: false, tieAdoption: false, lapseAdoption: false }

export function isAppealVoteError(error: unknown): error is AppealVoteError {
  return (APPEAL_VOTE_ERRORS as readonly unknown[]).includes(error)
}

export function appealVoteCopy(error: AppealVoteError): string {
  return error === 'votes_required' ? VOTES_REQUIRED_COPY : moveProblemCopy(error)
}

export function nodeVotesOf(input: {
  votesFor: number | null
  votesAgainst: number | null
  votesAbstain: number | null
  votesRecused: number | null
}): NodeVotes | undefined {
  if (input.votesFor === null && input.votesAgainst === null) return undefined
  return {
    for: input.votesFor ?? 0,
    against: input.votesAgainst ?? 0,
    abstain: input.votesAbstain ?? 0,
    recused: input.votesRecused ?? 0,
  }
}

export function isCountedVote(t: LifecycleTransition): boolean {
  return t.action.type === 'body_vote' && t.action.uncounted !== true
}

export function votePayload(votes: NodeVotes): Record<string, number> {
  return {
    votes_for: votes.for,
    votes_against: votes.against,
    votes_abstain: votes.abstain,
    votes_recused: votes.recused,
  }
}

export function appealVoteProblem(
  t: LifecycleTransition,
  payload: Record<string, unknown>,
): AppealVoteError | null {
  const problem = votingProblem(t.action, payload, FIRST_VOTE, () => false)
  return isAppealVoteError(problem) ? problem : null
}
