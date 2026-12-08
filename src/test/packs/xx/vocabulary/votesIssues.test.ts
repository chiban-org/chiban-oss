import { describe, expect, it } from 'vitest'
import type { LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { issuesOf } from './helpers'
import { xxVotesPack } from './votesPack'
import { XX_REGIONAL_PACK } from './votesRegional'
import { XX_SEATS_PACK } from './votesSeats'

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const AT = 'Lifecycle xx.votes_board@1 move decide'
const PROTEST = 'xx.votes_protest_seen'

const RECORDS_NO_MAJORITY = {
  approved: 'decided',
  approved_with_conditions: 'decided',
  denied: 'denied',
  no_majority: null,
}

function noMajorityPack(
  emits: string[],
  to: LifecycleTransition['to'] = RECORDS_NO_MAJORITY,
): PackManifest {
  return xxVotesPack({
    decide: (t) => ({
      ...t,
      to,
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

  it.each([
    ['moves the case on no majority', { ...RECORDS_NO_MAJORITY, no_majority: 'denied' }],
    ['sends every outcome to one state', 'decided'],
  ] as const)('refuses no majority on a move that %s', (_name, to) =>
    expect(issuesOf(noMajorityPack([], to))).toEqual([
      `${AT} offers no majority, so its to must map no_majority to null: a vote with no majority records the move and leaves the case where it is.`,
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

  it('refuses a pack field named member_votes on a vote that takes member votes', () => {
    const manifest = xxVotesPack({
      decide: (t) => ({
        ...t,
        action: {
          type: 'body_vote',
          outcomes: DECISIONS,
          extraFields: [
            { key: 'member_votes', label: 'Roll call', type: 'textarea', required: false },
          ],
          extraterritorialVotes: { when: { fact: 'parcelArea', in: ['xx.votes_etj'] } },
        },
      }),
      manifest: {
        areaKinds: [
          { key: 'xx.votes_city', label: 'City', caseKinds: ['application'] },
          { key: 'xx.votes_etj', label: 'Extraterritorial area', caseKinds: ['application'] },
        ],
        defaultArea: 'xx.votes_city',
      },
    }).manifest
    expect(issuesOf(manifest)).toEqual([
      `${AT} declares a field member_votes, which the member votes of this vote use.`,
    ])
  })

  it.each([
    [
      'a counted threshold without the body size',
      { thresholds: [{ votes: { fraction: [2, 3] } }] },
      'thresholds',
    ],
    [
      'a majority of the entire body without the body size',
      { thresholds: [{ votes: 'majority_of_entire_body' }] },
      'thresholds',
    ],
    [
      'no majority listed as an ordinary outcome',
      { outcomes: [...DECISIONS, 'no_majority'] },
      'noMajority',
    ],
    [
      'conditions from a link without the conditions field',
      { conditionsFrom: { link: 'xx.votes_regional_review' } },
      'conditionsFrom',
    ],
    [
      'a directed outcome the vote does not offer',
      { outcomeFrom: { link: 'xx.votes_regional_review', map: { disapprove: 'deny' } } },
      'outcomeFrom',
    ],
    [
      'an outcome rule that neither requires nor blocks',
      {
        outcomeRules: [{ outcomes: ['denied'], when: { fact: 'switch', key: 'xx.any', is: true } }],
      },
      'outcomeRules.0',
    ],
    [
      'excluded seats on an uncounted vote',
      { uncounted: true, excludeSeats: [{ seatClass: 'xx.class_one' }] },
      'excludeSeats',
    ],
  ] as const)('refuses %s', (_name, params, path) => {
    const manifest = xxVotesPack({
      decide: (t) => ({ ...t, action: { type: 'body_vote', outcomes: DECISIONS, ...params } }),
    }).manifest
    expect(issuesOf(manifest)).toContain(
      `lifecycle xx.votes_board@1: transition decide action body_vote params are invalid at ${path}`,
    )
  })

  it('accepts a majority of the entire body counted over those present without the body size', () => {
    const manifest = xxVotesPack({
      decide: (t) => ({
        ...t,
        action: {
          type: 'body_vote',
          outcomes: DECISIONS,
          denominator: 'present',
          thresholds: [{ votes: 'majority_of_entire_body' }],
        },
      }),
    }).manifest
    expect(issuesOf(manifest)).toEqual([])
  })
})
