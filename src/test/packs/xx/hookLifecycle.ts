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
import { XX_HOOK_ANSWER, XX_HOOK_CERTIFICATE, XX_HOOK_WINDOW } from './hookClocks'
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
import { XX_HOOK_LATE_TRANSITIONS } from './hookLateMoves'
import { XX_LIFECYCLE, XX_SR_TYPE } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'
import { routeOnCase, withRouteLifecycles } from './routeCases'
import { xxPackWith } from './variants'

const cited = { citation: XX_SR_CITATION }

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
    purpose: 'withdraw',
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
  ...XX_HOOK_LATE_TRANSITIONS,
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
    substeps: [
      { state: 'open', key: 'intake', label: 'Intake', onEntry: true },
      { state: 'granted', key: 'recorded', label: 'Recorded', onEntry: true },
      { state: 'granted', key: 'filed', label: 'Filed' },
    ],
    closesOn: 'staff_closes',
    reviewRequired: false,
  },
}

const RULES = [...XX_LIFECYCLE.manifest.rules, XX_HOOK_ANSWER, XX_HOOK_WINDOW, XX_HOOK_CERTIFICATE]

export const XX_HOOK_PACK: StatePack = withRouteLifecycles(
  xxPackWith({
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
          unmetText: "A court petition is pending. Record the court's ruling first.",
        },
      ],
    },
    pack: {
      ruleAreas: [{ title: 'All rules', rules: RULES }],
      appealRoutes: [
        routeOnCase(
          {
            key: 'xx.hookLifecycle.1',
            label: XX_SR_CITATION.label,
            from: { node: 'planning_decision' },
            node: 'court_petition',
            windowRuleKey: null,
            citation: XX_SR_CITATION,
          },
          'court_petition',
        ),
      ],
    },
  }),
)

export {
  XX_HOOK_ANSWER_KEY,
  XX_HOOK_CERTIFICATE_KEY,
  XX_HOOK_CLASSIFICATION_KEY,
  XX_HOOK_KEY,
  XX_HOOK_OPENED,
  XX_HOOK_TYPE_KEY,
  XX_HOOK_WINDOW_KEY,
}
