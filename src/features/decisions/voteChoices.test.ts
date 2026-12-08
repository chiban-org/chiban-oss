import { describe, expect, it } from 'vitest'
import { boardVoteChoicesOf, mergedVoteChoices } from './voteChoices'

describe('board vote choices', () => {
  it('names the base threshold and offers no majority', () =>
    expect(
      boardVoteChoicesOf({
        type: 'body_vote',
        outcomes: ['approved'],
        noMajority: true,
        bodySize: true,
        thresholds: [
          { when: { fact: 'event', event: 'xx.protest', occurred: true }, votes: { count: 6 } },
          { votes: { fraction: [3, 4] } },
        ],
      }),
    ).toEqual({
      noMajority: true,
      votesNeeded: '3 of every 4 members',
      directedConditions: [],
    }))

  it('names nothing for a plain vote', () =>
    expect(boardVoteChoicesOf({ type: 'body_vote', outcomes: ['approved'] })).toEqual({
      noMajority: false,
      votesNeeded: null,
      directedConditions: [],
    }))
})

describe('vote choices of a hearing that decides several applications', () => {
  const plain = { noMajority: false, votesNeeded: null, directedConditions: [] }
  const tied = {
    noMajority: true,
    votesNeeded: '3 of every 4 members',
    directedConditions: ['Screen the parking.'],
  }

  it('offers no majority when any application allows it, whichever comes first', () =>
    expect(mergedVoteChoices([plain, tied]).noMajority).toBe(true))

  it('names the votes needed and directed conditions only when every application agrees', () => {
    expect(mergedVoteChoices([plain, tied])).toEqual({
      noMajority: true,
      votesNeeded: null,
      directedConditions: [],
    })
    expect(mergedVoteChoices([tied, tied])).toEqual(tied)
    expect(mergedVoteChoices([tied])).toEqual(tied)
  })
})
