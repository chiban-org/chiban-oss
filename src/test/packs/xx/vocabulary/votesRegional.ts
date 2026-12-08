import type {
  Lifecycle,
  LinkKind,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { votesClassification, xxVotesPack } from './votesPack'

export const XX_AGENCY_KEY = 'xx.votes_agency'
export const XX_AGENCY_TYPE = 'AG'
export const XX_REGIONAL_LINK = 'xx.votes_regional_review'
export const AGENCY_DECIDE = 'agency_decide'
export const XX_REGIONAL_ACT_2 = {
  label: 'Vellmora Regional Act 2',
  url: 'https://laws.example/vellmora/regional-act',
}

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']

const AGENCY: Lifecycle = {
  key: XX_AGENCY_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'reviewing',
  states: [
    { key: 'reviewing', label: 'Reviewing', category: 'open' },
    { key: 'reviewed', label: 'Reviewed', category: 'closed_approved', terminal: true },
  ],
  transitions: [
    {
      key: AGENCY_DECIDE,
      label: 'Record the regional decision',
      from: 'reviewing',
      to: 'reviewed',
      action: {
        type: 'staff_action',
        outcomes: ['approve', 'disapprove'],
        extraFields: [
          { key: 'conditions', label: 'Conditions', type: 'textarea', required: false },
        ],
      },
      actors: ['official'],
      purpose: 'decide',
      citation: XX_REGIONAL_ACT_2,
    },
  ],
}

const AGENCY_CLASSIFICATION: ProceedingClassification = {
  ...votesClassification(),
  key: XX_AGENCY_KEY,
  label: 'Regional review',
  boardKind: null,
  lifecycleKey: XX_AGENCY_KEY,
}

const REGIONAL_LINK: LinkKind = {
  key: XX_REGIONAL_LINK,
  label: 'Regional review',
  from: 'application',
  to: 'application',
}

export const XX_REGIONAL_PACK: StatePack = xxVotesPack({
  decide: (t) => ({
    ...t,
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      conditions: true,
      conditionsFrom: { link: XX_REGIONAL_LINK },
      outcomeFrom: { link: XX_REGIONAL_LINK, map: { disapprove: 'denied' } },
    },
    citation: XX_REGIONAL_ACT_2,
  }),
  classifications: [AGENCY_CLASSIFICATION],
  lifecycles: [AGENCY],
  manifest: {
    linkKinds: [...(XX_INTAKE_LIFECYCLES.manifest.linkKinds ?? []), REGIONAL_LINK],
  },
})
