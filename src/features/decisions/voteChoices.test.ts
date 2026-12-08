import { describe, expect, it } from 'vitest'
import { boardVoteChoicesOf } from './voteChoices'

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
