import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { XX_SITE_REVIEW, XX_SR_TYPE } from '../lifecycle'
import { xxPackWith } from '../variants'

export const XX_MA_LIFECYCLE_KEY = 'xx.special_permit'
export const XX_MA_CLASSIFICATION_KEY = 'xx.special_permit'
export const XX_MA_TYPE_KEY = 'SP'
export const XX_MA_GRANTING_AUTHORITY = 'xx.sp_granting_authority'
export const XX_MA_CERTIFICATE = 'xx.deemed_grant_certificate'

const SUBDIVISION_ACT = {
  label: 'Vellmora Subdivision Act 81',
  url: 'https://laws.example/vellmora/subdivision-act',
}
const ZONING_ACT = {
  label: 'Vellmora Zoning Act 1',
  url: 'https://laws.example/vellmora/zoning-act',
}

const DECISION = 'xx.sp.decision'
const CLERK_NOTICE = 'xx.sp.clerk_notice'
const COURT_WINDOW = 'xx.sp.court_window'

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: SUBDIVISION_ACT,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
} as const

const RULES: ClockRule[] = [
  {
    ...SHARED,
    key: DECISION,
    label: 'Decide and file with the clerk',
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'xx.hearing_closed',
    length: { unit: 'days', value: 90 },
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'If the board has not both decided and filed its decision with the clerk, the permit is granted by operation of law.',
    },
    satisfiedBy: { allOf: ['decided', 'xx.decision_filed'] },
  },
  {
    ...SHARED,
    key: CLERK_NOTICE,
    label: 'Notify the clerk of the grant by law',
    clockType: 'action_due',
    whose: 'applicant',
    startEvent: 'xx.deemed_granted',
    length: { unit: 'days', value: 14 },
    consequence: {
      kind: 'none_stated',
      text: 'Until the applicant gives notice the clerk issues no certificate.',
    },
    satisfiedBy: ['xx.clerk_notified'],
  },
  {
    ...SHARED,
    key: COURT_WINDOW,
    label: 'Court challenge window',
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'xx.certified',
    length: { unit: 'days', value: 20 },
    consequence: { kind: 'none_stated', text: 'A challenge filed after this date is late.' },
  },
]

const FILED_BY_CLERK: Pick<LifecycleTransition, 'action' | 'actors'> = {
  action: { type: 'staff_action' },
  actors: ['town_clerk'],
}

const TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'take_up',
    label: 'Take up the petition',
    from: 'filed',
    to: 'before_board',
    action: { type: 'staff_action' },
    actors: ['official'],
  },
  {
    key: 'close_hearing',
    label: 'Close the public hearing',
    from: 'before_board',
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: ['xx.hearing_closed'],
    citation: SUBDIVISION_ACT,
  },
  {
    key: 'vote',
    label: 'Vote on the special permit',
    from: 'before_board',
    to: { approved: 'granted_unfiled', denied: 'denied_unfiled' },
    action: { type: 'body_vote', outcomes: ['approved', 'denied'] },
    actors: [XX_MA_GRANTING_AUTHORITY],
    purpose: 'decide',
    citation: ZONING_ACT,
  },
  {
    ...FILED_BY_CLERK,
    key: 'file_grant',
    label: 'File the grant with the clerk',
    from: 'granted_unfiled',
    to: 'granted',
    emits: ['xx.decision_filed'],
    citation: SUBDIVISION_ACT,
  },
  {
    ...FILED_BY_CLERK,
    key: 'file_denial',
    label: 'File the denial with the clerk',
    from: 'denied_unfiled',
    to: 'denied',
    emits: ['xx.decision_filed'],
    citation: SUBDIVISION_ACT,
  },
  {
    key: 'deemed_grant',
    label: 'Grant by operation of law',
    from: ['before_board', 'granted_unfiled', 'denied_unfiled'],
    to: { grant: 'deemed_granted' },
    action: { type: 'staff_action', outcomes: ['grant'] },
    actors: ['operation_of_law'],
    emits: ['xx.deemed_granted'],
    operationOfLaw: {
      clock: DECISION,
      trigger: 'on_elapse',
      select: [
        { when: { fact: 'event', event: 'xx.hearing_closed', occurred: true }, outcome: 'grant' },
      ],
      effectiveOn: 'original_due',
    },
    citation: SUBDIVISION_ACT,
  },
  {
    key: 'notify_clerk',
    label: 'Record the applicant’s notice to the clerk',
    from: 'deemed_granted',
    action: { type: 'staff_action' },
    actors: ['applicant', 'official'],
    emits: ['xx.clerk_notified'],
    citation: SUBDIVISION_ACT,
  },
  {
    ...FILED_BY_CLERK,
    key: 'certify',
    label: 'Certify the grant by operation of law',
    from: 'deemed_granted',
    to: 'certified',
    when: { fact: 'event', event: 'xx.clerk_notified', occurred: true },
    effects: [{ type: 'issue_certificate', certificate: XX_MA_CERTIFICATE }],
    emits: ['xx.certified'],
    citation: SUBDIVISION_ACT,
  },
]

export const XX_MA_LIFECYCLE: Lifecycle = {
  key: XX_MA_LIFECYCLE_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: [
    { key: 'filed', label: 'Filed', category: 'intake' },
    {
      key: 'before_board',
      label: 'Before the granting authority',
      category: 'open',
      authority: XX_MA_GRANTING_AUTHORITY,
    },
    { key: 'granted_unfiled', label: 'Granted, not yet filed', category: 'decided' },
    { key: 'denied_unfiled', label: 'Denied, not yet filed', category: 'decided' },
    { key: 'granted', label: 'Granted', category: 'closed_approved', terminal: true },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
    { key: 'deemed_granted', label: 'Granted by operation of law', category: 'decided' },
    {
      key: 'certified',
      label: 'Certified by the clerk',
      category: 'closed_approved',
      terminal: true,
    },
  ],
  transitions: TRANSITIONS,
}

const CLASSIFICATION: ProceedingClassification = {
  ...XX_SITE_REVIEW,
  key: XX_MA_CLASSIFICATION_KEY,
  label: 'Special permit',
  mandatoryRuleKeys: RULES.map((r) => r.key),
  lifecycleKey: XX_MA_LIFECYCLE_KEY,
}

export const XX_MA_TYPE: ApplicationTypeBody = {
  ...XX_SR_TYPE,
  key: XX_MA_TYPE_KEY,
  label: 'Special permit',
  prefix: XX_MA_TYPE_KEY,
  classification: XX_MA_CLASSIFICATION_KEY,
  bindings: CLASSIFICATION.mandatoryRuleKeys,
}

const ALL_RULES = [...XX_PACK.manifest.rules, ...RULES]

export const XX_MA_PACK: StatePack = xxPackWith({
  manifest: {
    rules: ALL_RULES,
    classifications: [...XX_PACK.manifest.classifications, CLASSIFICATION],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), XX_MA_LIFECYCLE],
    events: [
      ...(XX_PACK.manifest.events ?? []),
      { key: 'xx.hearing_closed', label: 'Public hearing closed' },
      { key: 'xx.decision_filed', label: 'Decision filed with the clerk' },
      { key: 'xx.deemed_granted', label: 'Granted by operation of law' },
      { key: 'xx.clerk_notified', label: 'Clerk notified of the grant by law' },
      { key: 'xx.certified', label: 'Grant by law certified' },
    ],
    authoritySlots: [
      {
        key: XX_MA_GRANTING_AUTHORITY,
        label: 'Special permit granting authority',
        citation: ZONING_ACT,
        boardTypes: ['land_board', 'review_panel'],
        boundBy: 'town',
      },
    ],
    certificateKinds: [
      {
        key: XX_MA_CERTIFICATE,
        label: 'Certificate of a grant by operation of law',
        numberPrefix: 'DG',
        citation: SUBDIVISION_ACT,
      },
    ],
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: ALL_RULES }] },
})
