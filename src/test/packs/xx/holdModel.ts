import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_FRAMES_GROUP, XX_HM, XX_HOLD_MODEL_KINDS, XX_WAIT_KINDS } from './holdKinds'
import { XX_LIFECYCLE, XX_SR_TYPE } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'
import { xxPackWith } from './variants'

export const XX_HOLD_MODEL_KEY = 'xx.hold_model'
export const XX_HOLD_MODEL_CLASSIFICATION_KEY = 'xx.hold_model_case'
export const XX_HOLD_MODEL_TYPE_KEY = 'HM'

function clock(key: string, label: string, startEvent: string, days: number): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: XX_SR_CITATION,
    clockType: 'action_due',
    whose: 'official',
    startEvent,
    length: { unit: 'days', value: days },
    direction: 'after',
    consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    allowedAdjustments: ['tolling'],
    overridePolicy: { policy: 'fixed' },
  }
}

const HOLD_MODEL_RULES: ClockRule[] = [
  {
    ...clock(XX_HM.answer, 'Answer deadline', XX_HM.answerStarted, 30),
    consequence: { kind: 'lifecycle_outcome', text: 'The lapse is recorded by law.' },
  },
  clock(XX_HM.firstWaitLimit, 'First wait limit', XX_HM.waitsStarted, 10),
  clock(XX_HM.secondWaitLimit, 'Second wait limit', XX_HM.waitsStarted, 20),
  {
    ...clock(XX_HM.overall, 'Overall time frame', XX_HM.opened, 120),
    cancelledBy: XX_HM.responseReceived,
  },
  {
    ...clock(XX_HM.completeness, 'Completeness time frame', XX_HM.opened, 30),
    satisfiedBy: [XX_HM.responseReceived],
  },
  clock(XX_HM.meeting, 'Meeting deadline', XX_HM.opened, 60),
  clock(XX_HM.incompleteLimit, 'Incomplete application limit', XX_HM.markedIncomplete, 180),
]

function staffMove(
  key: string,
  label: string,
  extra: Partial<LifecycleTransition> = {},
): LifecycleTransition {
  return {
    key,
    label,
    from: 'open',
    action: { type: 'staff_action' },
    actors: ['official'],
    ...extra,
  }
}

const placing = (holdKind: string) => ({
  effects: [{ type: 'place_hold' as const, holdKind, target: 'self' as const }],
})

export const XX_HOLD_MODEL: Lifecycle = {
  key: XX_HOLD_MODEL_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'open',
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: [
    staffMove('open_case', 'Open the case', { emits: [XX_HM.opened] }),
    staffMove('deficiency_notice', 'Send a deficiency notice', placing(XX_HM.deficiency)),
    staffMove('cure_deficiency', 'Record the cure', {
      effects: [{ type: 'release_hold', holdKind: XX_HM.deficiency, target: 'self' }],
    }),
    staffMove('certify_peril', 'Certify imminent peril', {
      emits: [XX_HM.perilCertified],
    }),
    staffMove('stay_pending_appeal', 'Stay pending appeal', placing(XX_HM.perilStay)),
    staffMove('mark_incomplete', 'Mark incomplete', {
      emits: [XX_HM.markedIncomplete],
      ...placing(XX_HM.incomplete),
    }),
    staffMove('receive_response', 'Receive the response', {
      emits: [XX_HM.responseReceived],
    }),
    staffMove('pause_for_review', 'Pause for review', placing(XX_HM.reviewPause)),
    staffMove('resume_review', 'Resume review', {
      effects: [{ type: 'release_hold', holdKind: XX_HM.reviewPause, target: 'self' }],
    }),
    staffMove('start_waits', 'Start both waits', {
      emits: [XX_HM.waitsStarted],
      effects: [
        { type: 'place_hold', holdKind: XX_HM.firstWait, target: 'self' },
        { type: 'place_hold', holdKind: XX_HM.secondWait, target: 'self' },
      ],
    }),
    staffMove('start_answer', 'Ask for an answer', { emits: [XX_HM.answerStarted] }),
    {
      key: 'answer_lapses',
      label: 'The answer lapses',
      from: 'open',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      operationOfLaw: { clock: XX_HM.answer, trigger: 'on_elapse', effectiveOn: 'original_due' },
      citation: XX_SR_CITATION,
    },
    staffMove('withdraw', 'Withdraw', { to: 'withdrawn', purpose: 'withdraw' }),
  ],
}

const XX_HOLD_MODEL_CLASSIFICATION: ProceedingClassification = {
  key: XX_HOLD_MODEL_CLASSIFICATION_KEY,
  label: 'Hold model case',
  mandatoryRuleKeys: HOLD_MODEL_RULES.map((r) => r.key),
  landUseRestriction: 'on_conditions',
  boardKind: null,
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be challenged in the Vellmora court within 30 days.',
  lifecycleKey: XX_HOLD_MODEL_KEY,
}

export const XX_HOLD_MODEL_TYPE: ApplicationTypeBody = {
  ...XX_SR_TYPE,
  key: XX_HOLD_MODEL_TYPE_KEY,
  label: 'Hold model case',
  prefix: 'HM',
  classification: XX_HOLD_MODEL_CLASSIFICATION_KEY,
  bindings: XX_HOLD_MODEL_CLASSIFICATION.mandatoryRuleKeys,
  workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
}

const RULES = [...XX_LIFECYCLE.manifest.rules, ...HOLD_MODEL_RULES]

const EVENTS = [
  { key: XX_HM.opened, label: 'Hold model case opened' },
  { key: XX_HM.perilCertified, label: 'Imminent peril certified' },
  { key: XX_HM.markedIncomplete, label: 'Marked incomplete' },
  { key: XX_HM.responseReceived, label: 'Applicant response received' },
  { key: XX_HM.waitsStarted, label: 'Both waits started' },
  { key: XX_HM.answerStarted, label: 'Answer asked for' },
]

export const XX_HOLD_MODEL_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: [...XX_LIFECYCLE.manifest.classifications, XX_HOLD_MODEL_CLASSIFICATION],
    lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_HOLD_MODEL],
    events: [...(XX_LIFECYCLE.manifest.events ?? []), ...EVENTS],
    switches: XX_LIFECYCLE.manifest.switches ?? [],
    clockGroups: [XX_FRAMES_GROUP],
    holdKinds: [
      ...(XX_LIFECYCLE.manifest.holdKinds ?? []),
      ...XX_HOLD_MODEL_KINDS,
      ...XX_WAIT_KINDS,
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
