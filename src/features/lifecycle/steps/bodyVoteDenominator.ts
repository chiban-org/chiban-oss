export interface VoteDenominatorParams {
  denominator?: 'seats' | 'present' | 'eligible'
  floor?: number
}

export interface VoteDenominatorFacts {
  seats: number
  present: number
  disqualified: number
  recusedInVote: number
}

export function bodyVoteDenominator(
  params: VoteDenominatorParams,
  facts: VoteDenominatorFacts,
): number {
  if (params.denominator === 'present') return facts.present
  if (params.denominator === 'eligible') {
    return Math.max(facts.seats - facts.disqualified - facts.recusedInVote, params.floor ?? 0)
  }
  return facts.seats
}
