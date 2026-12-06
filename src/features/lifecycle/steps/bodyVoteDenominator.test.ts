import { describe, expect, it } from 'vitest'
import { bodyVoteDenominator } from './bodyVoteDenominator'

const FACTS = { seats: 7, present: 6, disqualified: 2, recusedInVote: 1 }

describe('the body vote denominator', () => {
  it('counts seats by default', () => expect(bodyVoteDenominator({}, FACTS)).toBe(7))
  it('counts members present', () =>
    expect(bodyVoteDenominator({ denominator: 'present' }, FACTS)).toBe(6))
  it('counts eligible members', () =>
    expect(bodyVoteDenominator({ denominator: 'eligible' }, FACTS)).toBe(4))
  it('applies the floor', () =>
    expect(bodyVoteDenominator({ denominator: 'eligible', floor: 5 }, FACTS)).toBe(5))
})
