import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import {
  XX_SR_CITATION,
  XX_SR_COURT_WINDOW_KEY,
  XX_SR_DECISION_KEY,
  XX_SR_RECORD_GRANT_KEY,
  XX_SR_RULES,
} from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_SR_CLASSIFICATION_KEY = 'xx.site_review'
export const XX_SR_TYPE_KEY = 'SR'
export const XX_REVIEW_PROCESS_KEY = 'xx.review_process'

const cited = { citation: XX_SR_CITATION }

const TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'take_up',
    label: 'Take up',
    from: 'lodged',
    to: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: ['xx.review_opened'],
  },
  {
    key: 'decide',
    label: 'Decide',
    from: 'before_land_board',
    to: { grant: 'land_board_granted', deny: 'turned_down' },
    action: { type: 'body_vote', outcomes: ['grant', 'deny'] },
    actors: ['land_board'],
    effects: [{ type: 'start_follow_up', clock: XX_SR_RECORD_GRANT_KEY }],
    ...cited,
  },
  {
    key: 'extend_review',
    label: 'Extend the review',
    from: 'before_land_board',
    action: { type: 'staff_action' },
    actors: ['land_board'],
    requiresSwitch: 'xx.extensions_allowed',
    effects: [
      {
        type: 'adjust_clock',
        clock: XX_SR_DECISION_KEY,
        kind: 'extension',
        days: 14,
        reason: 'The land board extended its review.',
      },
    ],
  },
  {
    key: 'grant_by_silence',
    label: 'Grant by silence',
    from: 'before_land_board',
    to: { grant: 'granted_by_silence' },
    action: { type: 'staff_action', outcomes: ['grant'] },
    actors: ['operation_of_law'],
    emits: ['xx.granted_by_silence'],
    operationOfLaw: {
      clock: XX_SR_DECISION_KEY,
      trigger: 'on_elapse',
      select: [{ when: { fact: 'switch', key: 'xx.silence_grants', is: true }, outcome: 'grant' }],
      effectiveOn: 'original_due',
    },
    ...cited,
  },
  {
    key: 'reconsider',
    label: 'Reconsider',
    from: 'land_board_granted',
    to: 'before_land_board',
    action: { type: 'body_vote', outcomes: ['reopen'] },
    actors: ['land_board'],
    reopens: true,
    emits: ['xx.review_opened'],
    ...cited,
  },
  {
    key: 'abandon',
    label: 'Abandon',
    from: ['lodged', 'before_land_board'],
    to: 'abandoned',
    action: { type: 'staff_action' },
    actors: ['applicant'],
    ...cited,
  },
]

export const XX_REVIEW_PROCESS: Lifecycle = {
  key: XX_REVIEW_PROCESS_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'lodged',
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    {
      key: 'before_land_board',
      label: 'Before the land board',
      category: 'open',
      authority: 'land_board',
    },
    {
      key: 'land_board_granted',
      label: 'Granted by the land board',
      category: 'closed_approved',
      terminal: true,
    },
    { key: 'turned_down', label: 'Turned down', category: 'closed_denied', terminal: true },
    {
      key: 'granted_by_silence',
      label: 'Granted by silence',
      category: 'closed_approved',
      terminal: true,
    },
    { key: 'abandoned', label: 'Abandoned', category: 'closed_other', terminal: true },
  ],
  transitions: TRANSITIONS,
}

export const XX_SITE_REVIEW: ProceedingClassification = {
  key: XX_SR_CLASSIFICATION_KEY,
  label: 'Site review',
  mandatoryRuleKeys: [XX_SR_DECISION_KEY, XX_SR_COURT_WINDOW_KEY, XX_SR_RECORD_GRANT_KEY],
  boardKind: 'land_board',
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be challenged in the Vellmora court within 30 days.',
  lifecycleKey: XX_REVIEW_PROCESS_KEY,
}

export const XX_SR_TYPE: ApplicationTypeBody = {
  key: XX_SR_TYPE_KEY,
  label: 'Site review',
  prefix: 'SR',
  classification: XX_SR_CLASSIFICATION_KEY,
  formKey: 'bp-form',
  feeScheduleKey: 'board-fees',
  conditionLibraryKey: 'bp-conditions',
  checklistKeys: [],
  templateKeys: [],
  payTiming: 'at_intake',
  attestationText: 'I attest the information is true.',
  bindings: XX_SITE_REVIEW.mandatoryRuleKeys,
  workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
}

const RULES = [...XX_PACK.manifest.rules, ...XX_SR_RULES]

export const XX_LIFECYCLE: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: [...XX_PACK.manifest.classifications, XX_SITE_REVIEW],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), XX_REVIEW_PROCESS],
    lifecycleRoles: [],
    linkKinds: [
      { key: 'xx.related', label: 'Related case', from: 'application', to: 'application' },
    ],
    events: [
      { key: 'xx.review_opened', label: 'Review opened' },
      { key: 'xx.granted_by_silence', label: 'Granted by silence' },
    ],
    switches: [
      ...(XX_PACK.manifest.switches ?? []),
      { key: 'xx.silence_grants', label: 'Grants by silence', default: true },
      { key: 'xx.extensions_allowed', label: 'Board extensions', default: false },
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
