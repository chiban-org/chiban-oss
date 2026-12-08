import { describe, expect, it } from 'vitest'
import { memberVoteLines, seatedVoteProblem } from './memberVoteLines'

const A = '0b6c3f2e-1d4a-4c8e-9f10-2a6f8e1d4b11'
const B = '5e2a9c1b-7d3f-4b6a-8c20-1f9e7d6c5b22'
const C = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c33'

const COUNTS = { votes_for: 1, votes_against: 1, votes_abstain: 0, votes_recused: 1 }

describe('member votes', () => {
  it('reads one membership and vote per line', () => {
    expect(memberVoteLines(`${A} | for\n\n${B} | against`)).toEqual([
      { membershipId: A, vote: 'for' },
      { membershipId: B, vote: 'against' },
    ])
    expect(memberVoteLines(`${A} | maybe`)).toBeNull()
    expect(memberVoteLines(`${A} | for\n${A} | against`)).toBeNull()
  })

  it('needs the tallies to match the counts', () => {
    const lines = `${A} | for\n${B} | against\n${C} | recused`
    expect(seatedVoteProblem(lines, COUNTS, new Map())).toBeNull()
    expect(seatedVoteProblem(lines, { ...COUNTS, votes_for: 2 }, new Map())).toBe(
      'votes_inconsistent',
    )
  })

  it('refuses a vote by an excluded member but takes a recusal', () => {
    const lines = `${A} | for\n${B} | against\n${C} | recused`
    expect(seatedVoteProblem(lines, COUNTS, new Map([[B, 'seat_excluded:xx.class_one']]))).toBe(
      'seat_excluded:xx.class_one',
    )
    expect(
      seatedVoteProblem(lines, COUNTS, new Map([[C, 'extraterritorial_member_voted']])),
    ).toBeNull()
  })
})
