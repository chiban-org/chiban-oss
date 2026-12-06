import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import {
  XX_CHALLENGE,
  XX_CHALLENGE_CLASSIFICATION,
  XX_CHALLENGE_HOLD_KIND,
  XX_CHALLENGE_LINK_KIND,
} from './childLifecycle'
import { XX_HOLD_KINDS, XX_STAY_KIND } from './holdKinds'
import { XX_HOOK_COURT_RULED } from './hookCourtRuling'
import {
  XX_CHALLENGE_LINK,
  XX_HOOK_ANSWER_KEY,
  XX_HOOK_CERTIFICATE_KEY,
  XX_HOOK_CLASSIFICATION_KEY,
  XX_HOOK_KEY,
  XX_HOOK_OPENED,
  XX_HOOK_TYPE_KEY,
  XX_HOOK_WINDOW_KEY,
} from './hookKeys'
import { XX_LIFECYCLE, XX_SR_TYPE } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

const cited = { citation: XX_SR_CITATION }

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: XX_SR_CITATION,
  direction: 'after',
  overridePolicy: { policy: 'fixed' },
} as const

export const XX_HOOK_ANSWER: ClockRule = {
  ...SHARED,
  key: XX_HOOK_ANSWER_KEY,
  label: 'Answer deadline',
  clockType: 'action_due',
  whose: 'official',
  startEvent: XX_HOOK_OPENED,
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'lifecycle_outcome', text: 'The application is granted if nobody answers.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: true,
  allowedAdjustments: ['waiver', 'tolling'],
  satisfiedBy: ['final_action_taken'],
}

export const XX_HOOK_WINDOW: ClockRule = {
  ...SHARED,
  key: XX_HOOK_WINDOW_KEY,
  label: 'Challenge window',
  clockType: 'filing_window',
  whose: 'third_party',
  startEvent: 'final_action_taken',
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'A challenge filed after this date is late.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
}

export const XX_HOOK_CERTIFICATE: ClockRule = {
  ...SHARED,
  key: XX_HOOK_CERTIFICATE_KEY,
  label: 'Restriction certificate',
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'final_action_taken',
  length: { unit: 'days', value: 30 },
  consequence: { kind: 'none_stated', text: 'The certificate is overdue.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  onlyWhen: { fact: 'restrictionImposed', is: true },
}

const LATE_EFFECTS: LifecycleTransition['effects'] = [
  { type: 'reverse_fees', stage: 'at_approval', leaving: ['decided'] },
  { type: 'supersede', transitions: ['by_law_grant'] },
  { type: 'add_decision_node', kind: 'planning_decision' },
]

export const XX_HOOK_TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'open_case',
    label: 'Open the case',
    from: 'open',
    action: { type: 'staff_action' },
    actors: ['official', 'court'],
    emits: [XX_HOOK_OPENED],
  },
  {
    key: 'open_case_and_tell_parent',
    label: 'Open the case and tell the parent',
    from: 'open',
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: [XX_HOOK_OPENED],
    effects: [{ type: 'emit_on_parent', event: XX_HOOK_OPENED }],
  },
  {
    key: 'grant',
    label: 'Grant',
    from: 'open',
    to: 'granted',
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: ['final_action_taken'],
    ...cited,
  },
  {
    key: 'refuse',
    label: 'Refuse',
    from: 'open',
    to: 'refused',
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: ['final_action_taken'],
    ...cited,
  },
  {
    key: 'grant_with_conditions',
    label: 'Grant with conditions',
    from: 'open',
    to: 'granted',
    action: { type: 'body_vote', outcomes: ['approved_with_conditions'] },
    actors: ['official'],
    emits: ['final_action_taken'],
    ...cited,
  },
  {
    key: 'withdraw',
    label: 'Withdraw',
    from: 'open',
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['official', 'applicant'],
  },
  {
    key: 'by_law_grant',
    label: 'Granted by operation of law',
    from: 'open',
    to: 'granted_by_law',
    action: { type: 'staff_action' },
    actors: ['operation_of_law'],
    emits: ['final_action_taken'],
    effects: [{ type: 'add_decision_node', kind: 'planning_decision' }],
    operationOfLaw: {
      clock: XX_HOOK_ANSWER_KEY,
      trigger: 'on_elapse',
      effectiveOn: 'original_due',
    },
    ...cited,
  },
  {
    key: 'lapse',
    label: 'Record the lapse',
    from: 'open',
    action: { type: 'record_lapse', clocks: [XX_HOOK_ANSWER_KEY] },
    actors: ['official'],
  },
  {
    key: 'stay',
    label: 'Stay the case',
    from: 'open',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'place_hold', holdKind: XX_STAY_KIND, target: 'self' }],
  },
  {
    key: 'lift',
    label: 'Lift the stay',
    from: 'open',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [{ type: 'release_hold', holdKind: XX_STAY_KIND, target: 'self' }],
  },
  {
    key: 'vote_late_refuse',
    label: 'Refuse by a late vote',
    from: 'granted_by_law',
    to: 'refused',
    action: { type: 'staff_action', outcomes: ['denied'] },
    actors: ['official'],
    lateEntry: true,
    emits: ['final_action_taken'],
    effects: LATE_EFFECTS,
    ...cited,
  },
  {
    key: 'vote_late_grant',
    label: 'Grant by a late vote',
    from: 'granted_by_law',
    to: 'granted',
    action: { type: 'staff_action', outcomes: ['approved'] },
    actors: ['official'],
    lateEntry: true,
    emits: ['final_action_taken'],
    effects: LATE_EFFECTS,
    ...cited,
  },
  {
    key: 'note_late',
    label: 'Note a late step',
    from: 'granted_by_law',
    action: { type: 'staff_action' },
    actors: ['official'],
    lateEntry: true,
  },
  {
    key: 'court_reverse',
    label: 'Reverse by court order',
    from: 'granted',
    to: 'refused',
    action: { type: 'staff_action' },
    actors: ['court'],
    effects: [{ type: 'supersede', transitions: ['grant'] }],
    ...cited,
  },
  XX_HOOK_COURT_RULED,
  {
    key: 'court_remand',
    label: 'Remand by court order',
    from: ['refused', 'granted'],
    to: 'open',
    action: { type: 'staff_action' },
    actors: ['court'],
    reopens: true,
    ...cited,
  },
  {
    key: 'withdraw_all',
    label: 'Withdraw every challenge',
    from: 'granted',
    action: { type: 'staff_action' },
    actors: ['official'],
    effects: [
      {
        type: 'close_related',
        link: XX_CHALLENGE_LINK,
        transition: 'withdraw',
        direction: 'incoming',
      },
    ],
  },
  {
    key: 'close',
    label: 'Close',
    from: ['granted', 'granted_by_law'],
    to: 'closed',
    action: { type: 'staff_action' },
    actors: ['official'],
  },
  {
    key: 'reconsider',
    label: 'Reconsider',
    from: 'refused',
    to: 'open',
    action: { type: 'staff_action' },
    actors: ['official'],
    reopens: true,
    ...cited,
  },
]

export const XX_HOOK: Lifecycle = {
  key: XX_HOOK_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'open',
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    { key: 'granted', label: 'Granted', category: 'decided' },
    {
      key: 'granted_by_law',
      label: 'Granted by operation of law',
      category: 'decided',
      portalLabel: 'Granted by operation of law',
    },
    {
      key: 'refused',
      label: 'Refused',
      category: 'closed_denied',
      terminal: true,
    },
    { key: 'closed', label: 'Closed', category: 'closed_approved', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: XX_HOOK_TRANSITIONS,
}

export const XX_HOOK_CLASSIFICATION: ProceedingClassification = {
  key: XX_HOOK_CLASSIFICATION_KEY,
  label: 'Hook case',
  mandatoryRuleKeys: [XX_HOOK_ANSWER_KEY, XX_HOOK_WINDOW_KEY, XX_HOOK_CERTIFICATE_KEY],
  landUseRestriction: 'on_conditions',
  boardKind: null,
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be challenged in the Vellmora court within 30 days.',
  lifecycleKey: XX_HOOK_KEY,
}

export const XX_HOOK_TYPE: ApplicationTypeBody = {
  ...XX_SR_TYPE,
  key: XX_HOOK_TYPE_KEY,
  label: 'Hook case',
  prefix: 'HK',
  classification: XX_HOOK_CLASSIFICATION_KEY,
  bindings: XX_HOOK_CLASSIFICATION.mandatoryRuleKeys,
  workflow: {
    allowsDirectIssue: false,
    substeps: [
      { state: 'open', key: 'intake', label: 'Intake', onEntry: true },
      { state: 'granted', key: 'recorded', label: 'Recorded', onEntry: true },
      { state: 'granted', key: 'filed', label: 'Filed' },
    ],
    closesOn: 'final_action',
  },
}

const RULES = [...XX_LIFECYCLE.manifest.rules, XX_HOOK_ANSWER, XX_HOOK_WINDOW, XX_HOOK_CERTIFICATE]

export const XX_HOOK_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: [
      ...XX_LIFECYCLE.manifest.classifications,
      XX_HOOK_CLASSIFICATION,
      XX_CHALLENGE_CLASSIFICATION,
    ],
    lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_HOOK, XX_CHALLENGE],
    lifecycleRoles: [],
    events: [
      ...(XX_LIFECYCLE.manifest.events ?? []),
      { key: XX_HOOK_OPENED, label: 'Hook case opened' },
    ],
    switches: XX_LIFECYCLE.manifest.switches ?? [],
    holdKinds: [...XX_HOLD_KINDS, XX_CHALLENGE_HOLD_KIND],
    linkKinds: [
      ...(XX_LIFECYCLE.manifest.linkKinds ?? []),
      XX_CHALLENGE_LINK_KIND,
      {
        key: 'court_petition',
        label: 'Court petition',
        from: 'appeal',
        to: 'application',
        targetsMove: true,
      },
    ],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: RULES }],
    appealRoutes: [
      {
        from: 'planning_decision',
        to: 'court_petition',
        windowRuleKey: null,
        citation: XX_SR_CITATION,
      },
    ],
  },
})

export {
  XX_HOOK_ANSWER_KEY,
  XX_HOOK_CERTIFICATE_KEY,
  XX_HOOK_CLASSIFICATION_KEY,
  XX_HOOK_KEY,
  XX_HOOK_OPENED,
  XX_HOOK_TYPE_KEY,
  XX_HOOK_WINDOW_KEY,
}
