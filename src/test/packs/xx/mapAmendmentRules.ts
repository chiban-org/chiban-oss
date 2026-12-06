import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  ClockRule,
  FactCondition,
  OperationOfLawConsequence,
  ProceedingClassification,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_MA_CERTIFICATE, XX_MA_EVENTS, XX_MA_LIFECYCLE_KEY } from './mapAmendmentKeys'
import { XX_MA_NOTICE_LEADS, XX_MA_NOTICES } from './mapAmendmentNotices'

export const XX_MA_CLASSIFICATION_KEY = 'xx.map_amendment'
export const XX_MA_TYPE_KEY = 'MA'

const MAP_ACT = { label: 'Vellmora Permit Act 40', url: 'https://laws.example/vellmora/permit-act' }

const REGIME_211: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_211',
}
const REGIME_2111: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_2111',
}

export const XX_MA_LEGISLATIVE_CONSEQUENCE: OperationOfLawConsequence = {
  kind: 'by_operation_of_law',
  text: 'If the council does not act in time, the commission recommendation becomes final.',
  trigger: 'automatic',
  result: 'recommendation_final',
  satisfiedBy: 'decision',
  showsOutcomeAndAppeal: true,
}

function clock(
  shape: Pick<ClockRule, 'key' | 'label' | 'startEvent' | 'consequence'> &
    Partial<ClockRule> & { days: number },
): ClockRule {
  const { days, ...rest } = shape
  return {
    kind: 'clock',
    version: 1,
    citation: MAP_ACT,
    clockType: 'action_due',
    whose: 'board',
    length: { unit: 'days', value: days },
    direction: 'after',
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    ...rest,
  }
}

export const XX_MA_CLOCKS: ClockRule[] = [
  clock({
    key: 'xx.ma.commission',
    label: 'Commission recommendation deadline',
    startEvent: 'application_completed',
    satisfiedBy: [XX_MA_EVENTS.recommendationVoted, XX_MA_EVENTS.tieVote],
    days: 60,
    consequence: {
      kind: 'none_stated',
      text: 'If the commission does not recommend in time and the time was not waived, the case goes forward without a recommendation.',
    },
    waivable: true,
    waiverConsent: 'applicant_written',
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'xx.ma.tie',
    label: 'Commission tie deadline',
    startEvent: XX_MA_EVENTS.tieVote,
    satisfiedBy: [XX_MA_EVENTS.recommendationVoted],
    days: 30,
    consequence: {
      kind: 'none_stated',
      text: 'If the commission does not break the tie in time, the case goes forward without a recommendation.',
    },
    allowedAdjustments: [],
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'xx.ma.legislative',
    label: 'Council action deadline',
    startEvent: XX_MA_EVENTS.recommendationMade,
    satisfiedBy: ['final_action_taken'],
    days: 90,
    consequence: {
      kind: 'lifecycle_outcome',
      text: XX_MA_LEGISLATIVE_CONSEQUENCE.text,
    },
    letterText: { open: 'The legislative body must take final action by {due}.' },
    extension: { allowed: false, note: 'The act allows no extension of the council deadline.' },
    allowedAdjustments: [],
    onlyWhen: REGIME_211,
  }),
  clock({
    key: 'xx.ma.review_window',
    label: 'Time to ask the council to review',
    startEvent: XX_MA_EVENTS.recommendationMade,
    satisfiedBy: [XX_MA_EVENTS.reviewRequested],
    days: 21,
    consequence: { kind: 'lifecycle_outcome', text: XX_MA_LEGISLATIVE_CONSEQUENCE.text },
    letterText: {
      open: 'The recommendation becomes final unless review by the legislative body is asked for by {due}.',
      lapsed:
        'The recommendation became final because review by the legislative body was not asked for by {due}.',
    },
    whose: 'third_party',
    allowedAdjustments: [],
    onlyWhen: REGIME_2111,
  }),
  clock({
    key: 'xx.ma.post_request_deadline',
    label: 'Council deadline after a review request',
    startEvent: XX_MA_EVENTS.reviewRequested,
    anchorEvent: XX_MA_EVENTS.recommendationMade,
    satisfiedBy: ['final_action_taken'],
    days: 90,
    consequence: {
      kind: 'none_stated',
      text: "The statute sets no deadline; the town's ordinance does.",
    },
    onlyWhen: [
      REGIME_2111,
      { fact: 'localOption', option: 'map_amendment_post_request_deadline', is: true },
    ],
  }),
  clock({
    key: XX_MA_CERTIFICATE,
    label: 'Restriction certificate',
    startEvent: 'final_action_taken',
    days: 30,
    whose: 'official',
    consequence: { kind: 'none_stated', text: 'The certificate is overdue.' },
    cancelledBy: 'final_action_taken',
    onlyWhen: { fact: 'restrictionImposed', is: true },
  }),
  clock({
    key: 'xx.appeal.map_court',
    label: 'Court appeal of a map amendment',
    startEvent: 'final_action_taken',
    days: 30,
    clockType: 'filing_window',
    whose: 'third_party',
    consequence: { kind: 'appeal_untimely', text: 'An appeal filed after this date is untimely.' },
  }),
]

export const XX_MA_RULES = [...XX_MA_CLOCKS, ...XX_MA_NOTICE_LEADS, ...XX_MA_NOTICES]

const BASE_ABUTTERS = XX_PACK.manifest.classifications.find(
  (c) => c.key === 'xx.board_variance',
)?.abutters

export const XX_MA_CLASSIFICATION: ProceedingClassification = {
  key: XX_MA_CLASSIFICATION_KEY,
  label: 'Map amendment',
  mandatoryRuleKeys: [...XX_MA_CLOCKS, ...XX_MA_NOTICE_LEADS].map((r) => r.key),
  boardKind: 'land_board',
  legislativeBoardKind: 'council',
  landUseRestriction: 'on_conditions',
  acceptance: 'staff',
  abutters: BASE_ABUTTERS ?? null,
  noticeRequirementKeys: XX_MA_NOTICES.map((r) => r.key),
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'required',
  recordingRequired: false,
  resubmissionBar: {
    appliesWhen: { option: 'map_amendment_resubmission_bar', is: true },
    months: 24,
    citation: { label: 'Vellmora Code 9', url: 'https://laws.example/vellmora/code' },
  },
  appealRights: 'A map amendment may be appealed to the Vellmora court under Permit Act 40.',
  lifecycleKey: XX_MA_LIFECYCLE_KEY,
}

export const XX_MA_TYPE: ApplicationTypeBody = {
  key: XX_MA_TYPE_KEY,
  label: 'Map amendment',
  prefix: 'MA',
  classification: XX_MA_CLASSIFICATION_KEY,
  formKey: 'bp-form',
  feeScheduleKey: 'board-fees',
  conditionLibraryKey: 'bp-conditions',
  checklistKeys: [],
  templateKeys: [],
  payTiming: 'at_intake',
  attestationText: 'I attest the information is true.',
  bindings: XX_MA_CLASSIFICATION.mandatoryRuleKeys,
  workflow: {
    allowsDirectIssue: false,
    substeps: [
      { state: 'commission_review', key: 'hearing', label: 'Hearing', onEntry: true },
      { state: 'tied', key: 'tie', label: 'Tie vote', onEntry: true },
      {
        state: 'awaiting_legislative_body',
        key: 'recommended',
        label: 'Recommended',
        onEntry: true,
      },
      {
        state: 'with_legislative_body',
        key: 'with_legislative_body',
        label: 'With the legislative body',
        onEntry: true,
      },
      { state: 'adopted', key: 'adopted', label: 'Adopted', onEntry: true },
    ],
    closesOn: 'final_action',
  },
}
