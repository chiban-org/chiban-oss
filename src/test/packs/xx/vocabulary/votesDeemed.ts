import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxVotesPack } from './votesPack'

export const XX_DEEMED_APPROVED = 'xx.deemed_approved'
export const NOTE_DEEMED = 'note_deemed_approval'
export const REVIEW_VOTE = 'review_vote'
export const XX_PERMIT_ACT_51 = {
  label: 'Vellmora Permit Act 51',
  url: 'https://laws.example/vellmora/permit-act',
}

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const AFTER_DEEMED = { fact: 'event', event: XX_DEEMED_APPROVED, occurred: true } as const

export type OutcomeRuleArm = { requires: string[] } | { blocked: true }

const NOTE: LifecycleTransition = {
  key: NOTE_DEEMED,
  label: 'Record the deemed approval',
  from: 'under_review',
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_DEEMED_APPROVED],
  citation: XX_PERMIT_ACT_51,
}

function review(arm: OutcomeRuleArm): LifecycleTransition {
  return {
    key: REVIEW_VOTE,
    label: 'Vote on the review',
    from: 'under_review',
    to: { approved: 'decided', denied: 'denied' },
    action: {
      type: 'body_vote',
      outcomes: ['approved', 'denied'],
      findings: true,
      thresholds: [{ votes: 'majority_of_those_voting' }],
      outcomeRules: [{ outcomes: ['denied'], when: AFTER_DEEMED, ...arm }],
    },
    actors: ['land_board'],
    citation: XX_PERMIT_ACT_51,
  }
}

export function xxDeemedPack(arm: OutcomeRuleArm): StatePack {
  return xxVotesPack({
    decide: (t) => ({
      ...t,
      action: {
        type: 'body_vote',
        outcomes: DECISIONS,
        findings: true,
        outcomeRules: [{ outcomes: ['denied'], when: AFTER_DEEMED, ...arm }],
      },
      citation: XX_PERMIT_ACT_51,
    }),
    transitions: [NOTE, review(arm)],
    events: [{ key: XX_DEEMED_APPROVED, label: 'Deemed approved' }],
  })
}
