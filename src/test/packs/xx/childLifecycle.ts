import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  HoldKind,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  ProceedingClassification,
} from '@/features/packs/schema'
import {
  XX_CHALLENGE_CLASSIFICATION_KEY,
  XX_CHALLENGE_HOLD,
  XX_CHALLENGE_KEY,
  XX_CHALLENGE_LINK,
  XX_CHALLENGE_TYPE_KEY,
} from './hookKeys'
import { XX_SR_TYPE } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'

const cited = { citation: XX_SR_CITATION }
const resume = {
  type: 'resume_parent',
  holdKind: XX_CHALLENGE_HOLD,
  link: XX_CHALLENGE_LINK,
} as const

const TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'file',
    label: 'File the challenge',
    from: 'filed',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [{ type: 'suspend_parent', holdKind: XX_CHALLENGE_HOLD, link: XX_CHALLENGE_LINK }],
  },
  {
    key: 'uphold',
    label: 'Uphold the decision',
    from: 'filed',
    to: 'upheld',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [resume],
    ...cited,
  },
  {
    key: 'sustain',
    label: 'Sustain the challenge',
    from: 'filed',
    to: 'sustained',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [
      resume,
      {
        type: 'reverse_parent',
        link: XX_CHALLENGE_LINK,
        transitions: ['grant'],
        transition: 'court_reverse',
      },
    ],
    ...cited,
  },
  {
    key: 'rule_sustain',
    label: 'Sustain the challenge by ruling',
    from: 'filed',
    to: 'sustained',
    action: { type: 'court_ruling', outcomes: ['reversed'] },
    actors: ['court'],
    effects: [
      resume,
      {
        type: 'reverse_parent',
        link: XX_CHALLENGE_LINK,
        transitions: ['grant'],
        transition: 'court_ruled',
      },
    ],
    ...cited,
  },
  {
    key: 'remand',
    label: 'Remand the decision',
    from: 'filed',
    to: 'remanded',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [{ type: 'remand_parent', link: XX_CHALLENGE_LINK, transition: 'court_remand' }],
  },
  {
    key: 'withdraw',
    label: 'Withdraw the challenge',
    from: 'filed',
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['official'],
  },
]

export const XX_CHALLENGE: Lifecycle = {
  key: XX_CHALLENGE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: [
    { key: 'filed', label: 'Filed', category: 'open' },
    { key: 'upheld', label: 'Decision upheld', category: 'closed_denied', terminal: true },
    { key: 'sustained', label: 'Challenge sustained', category: 'closed_approved', terminal: true },
    { key: 'remanded', label: 'Remanded', category: 'closed_other', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: TRANSITIONS,
}

export const XX_CHALLENGE_CLASSIFICATION: ProceedingClassification = {
  key: XX_CHALLENGE_CLASSIFICATION_KEY,
  label: 'Challenge',
  mandatoryRuleKeys: [],
  boardKind: null,
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be challenged in the Vellmora court within 30 days.',
  lifecycleKey: XX_CHALLENGE_KEY,
}

export const XX_CHALLENGE_TYPE: ApplicationTypeBody = {
  ...XX_SR_TYPE,
  key: XX_CHALLENGE_TYPE_KEY,
  label: 'Challenge',
  prefix: 'CH',
  classification: XX_CHALLENGE_CLASSIFICATION_KEY,
  bindings: [],
  workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'final_action' },
}

export const XX_CHALLENGE_LINK_KIND: LinkKind = {
  key: XX_CHALLENGE_LINK,
  label: 'Challenge',
  from: 'application',
  to: 'application',
  targetsMove: true,
  mayReopen: true,
}

export const XX_CHALLENGE_HOLD_KIND: HoldKind = {
  key: XX_CHALLENGE_HOLD,
  label: 'Challenge pending',
}
