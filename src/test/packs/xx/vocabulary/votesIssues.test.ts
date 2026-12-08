import { describe, expect, it } from 'vitest'
import type { PackManifest } from '@/features/packs/schema'
import { issuesOf } from './helpers'
import { xxVotesPack } from './votesPack'
import { XX_REGIONAL_PACK } from './votesRegional'
import { XX_SEATS_PACK } from './votesSeats'

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const AT = 'Lifecycle xx.votes_board@1 move decide'
const PROTEST = 'xx.votes_protest_seen'

function noMajorityPack(emits: string[]): PackManifest {
  return xxVotesPack({
    decide: (t) => ({
      ...t,
      to: {
        approved: 'decided',
        approved_with_conditions: 'decided',
        denied: 'denied',
        no_majority: null,
      },
      action: { type: 'body_vote', outcomes: DECISIONS, noMajority: true },
      emits,
      outcomeEmits: {
        approved: ['board_vote'],
        approved_with_conditions: ['board_vote'],
        denied: ['board_vote'],
      },
    }),
  }).manifest
}

describe('votes in a pack', () => {
  it('accepts no majority when the decision events are listed by outcome', () =>
    expect(issuesOf(noMajorityPack([]))).toEqual([]))

  it('refuses no majority on a move that emits on every outcome', () =>
    expect(issuesOf(noMajorityPack(['final_action_taken']))).toEqual([
      `${AT} offers no majority but emits final_action_taken on every outcome; list them under outcomeEmits for the outcomes that decide.`,
    ]))

  it('counts an event read by a threshold as used', () => {
    const manifest = xxVotesPack({
      decide: (t) => ({
        ...t,
        action: {
          type: 'body_vote',
          outcomes: DECISIONS,
          bodySize: true,
          thresholds: [
            {
              when: { fact: 'event', event: PROTEST, occurred: true },
              votes: { fraction: [3, 4] },
            },
          ],
        },
      }),
      transitions: [
        {
          key: 'note_protest',
          label: 'Note a protest',
          from: 'under_review',
          action: { type: 'staff_action' },
          actors: ['official'],
          emits: [PROTEST],
        },
      ],
      events: [{ key: PROTEST, label: 'Protest seen' }],
    }).manifest
    expect(issuesOf(manifest)).toEqual([])
  })

  it('accepts a vote directed through a declared link kind', () =>
    expect(issuesOf(XX_REGIONAL_PACK.manifest)).toEqual([]))

  it('refuses a vote directed through a link kind the pack does not declare', () => {
    const manifest = xxVotesPack({
      decide: (t) => ({
        ...t,
        action: {
          type: 'body_vote',
          outcomes: DECISIONS,
          conditions: true,
          conditionsFrom: { link: 'xx.votes_unknown_link' },
          outcomeFrom: { link: 'xx.votes_unknown_link', map: { disapprove: 'denied' } },
        },
      }),
    }).manifest
    expect(issuesOf(manifest)).toEqual([
      `${AT} takes its conditions from link xx.votes_unknown_link, which is not a link kind into this case.`,
      `${AT} takes its outcome from link xx.votes_unknown_link, which is not a link kind into this case.`,
    ])
  })

  it('accepts excluded seats of a declared seat class', () =>
    expect(issuesOf(XX_SEATS_PACK.manifest)).toEqual([]))

  it('refuses an excluded seat class the pack does not declare', () =>
    expect(
      issuesOf({
        ...XX_SEATS_PACK.manifest,
        seatClasses: [{ key: 'xx.class_two', label: 'Class II' }],
      }),
    ).toEqual([
      'Lifecycle xx.votes_board@1 move decide excludes seat class xx.class_one, which the pack does not declare.',
    ]))
})
