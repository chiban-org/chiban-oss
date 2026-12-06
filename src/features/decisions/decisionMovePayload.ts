import type { DecisionCondition } from '@/db/schema'
import type { RecordDecisionInput } from '@/features/decisions/recordDecision'

const BEFORE_ISSUANCE = 'Before issuance: '

function conditionText(conditions: readonly DecisionCondition[]): string | undefined {
  if (conditions.length === 0) return undefined
  return conditions.map((c) => `${c.precedent ? BEFORE_ISSUANCE : ''}${c.text}`).join('\n')
}

function voteCount(input: RecordDecisionInput, vote: 'abstain' | 'recused'): number {
  return input.votes.members.filter((m) => m.vote === vote).length
}

export function decisionMovePayload(
  input: RecordDecisionInput,
  venue: { hearingId: string | null; meetingId: string },
): Record<string, unknown> {
  return {
    motion: input.motion,
    votes_for: input.votes.for,
    votes_against: input.votes.against,
    votes_abstain: input.votes.abstain,
    votes_recused: voteCount(input, 'recused'),
    findings: input.findings.trim(),
    conditions: conditionText(input.conditions ?? []),
    hearing_id: venue.hearingId ?? undefined,
    meeting_id: venue.meetingId,
  }
}
