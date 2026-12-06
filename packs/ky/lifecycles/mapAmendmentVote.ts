import type { FormField } from '@/features/forms/formSchema'
import type { FactCondition } from '@/features/packs/schema'
import { KY_MA_EVENTS } from '../events'

export const KY_MA_OUTCOMES = ['approved', 'approved_with_conditions', 'denied'] as const
const APPROVING = ['approved', 'approved_with_conditions']

export const KY_PLAN_FINDING_FIELD: FormField = {
  key: 'plan_finding',
  label: 'Comprehensive plan finding',
  type: 'select',
  required: false,
  options: [
    { value: 'agrees_with_plan', label: 'The amendment agrees with the comprehensive plan' },
    {
      value: 'existing_zoning_inappropriate',
      label: 'The existing zoning is inappropriate and the proposed zoning is appropriate',
    },
    {
      value: 'major_changes_unanticipated',
      label:
        'Major economic, physical or social changes in the area, not anticipated in the comprehensive plan, have substantially altered its basic character',
    },
  ],
}

export const KY_EVIDENCE_FIELD: FormField = {
  key: 'evidence_summary',
  label: 'Summary of the evidence',
  type: 'textarea',
  required: true,
}

const FORBIDS = ['adopted_recommendation']
const FORWARDED: FactCondition = {
  fact: 'event',
  event: KY_MA_EVENTS.forwarded,
  occurred: true,
}

const BASIS = {
  choices: [
    { value: 'adopted_recommendation', label: 'Adopted the recommendation without a hearing' },
    { value: 'commission_record', label: "Decided on the commission's record" },
    { value: 'own_hearing', label: 'Held its own hearing' },
  ],
  heldHearingChoice: 'own_hearing',
  recommendationChoice: 'adopted_recommendation',
}

const THRESHOLDS = [
  {
    override: true,
    outcomes: APPROVING,
    votes: 'majority_of_entire_body',
    requires: ['findings', 'plan_finding'],
    forbidsBasis: FORBIDS,
  },
  {
    override: true,
    outcomes: ['denied'],
    votes: 'majority_of_entire_body',
    requires: ['findings'],
    forbidsBasis: FORBIDS,
  },
  {
    override: false,
    outcomes: APPROVING,
    when: FORWARDED,
    votes: 'majority_of_those_voting',
    requires: ['findings', 'plan_finding'],
    forbidsBasis: FORBIDS,
  },
  {
    override: false,
    outcomes: ['denied'],
    when: FORWARDED,
    votes: 'majority_of_those_voting',
    requires: ['findings'],
    forbidsBasis: FORBIDS,
  },
  {
    override: false,
    basis: ['own_hearing'],
    outcomes: APPROVING,
    votes: 'majority_of_those_voting',
    requires: ['findings', 'plan_finding'],
  },
  {
    override: false,
    basis: ['own_hearing'],
    outcomes: ['denied'],
    votes: 'majority_of_those_voting',
    requires: ['findings'],
  },
  {
    override: false,
    basis: ['adopted_recommendation', 'commission_record'],
    votes: 'majority_of_those_voting',
  },
]

export const KY_RECOMMEND_ACTION = {
  type: 'body_vote',
  outcomes: [...KY_MA_OUTCOMES],
  findings: true,
  conditions: true,
  venue: 'held_hearing',
  extraFields: [KY_PLAN_FINDING_FIELD, KY_EVIDENCE_FIELD],
  requiredFields: [{ outcomes: APPROVING, fields: ['plan_finding'] }],
} as const

export const KY_FINAL_ACTION = {
  type: 'body_vote',
  outcomes: [...KY_MA_OUTCOMES],
  findings: true,
  conditions: true,
  bodySize: true,
  basis: BASIS,
  overrideAgainst: ['recommend'],
  extraFields: [KY_PLAN_FINDING_FIELD],
  thresholds: THRESHOLDS,
} as const
