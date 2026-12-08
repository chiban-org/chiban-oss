import type {
  AppealRoute,
  BoardType,
  ClockRule,
  HoldKind,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { xxPackWith } from '../variants'

export const XX_VT_PERMIT_KEY = 'xx.vt_permit'
export const XX_VT_APPEAL_KEY = 'xx.vt_appeal'
export const XX_VT_APPEAL_BODY = 'xx.vt_appeal_body'
export const XX_VT_STAY = 'xx.appeal_stay'
export const XX_VT_APPEAL_OF = 'xx.vt_appeal_of'
export const XX_VT_ROUTE = 'xx.vt_permit_appeal'
export const XX_VT_TYPE_KEY = 'VTP'
export const XX_VT_APPEAL_WINDOW = 'xx.vt.appeal_window'
export const XX_VT_PERMIT_START = 'xx.vt.permit_start'
const PERMIT_EXERCISE = 'xx.vt.permit_exercise'

const PLANNING_ACT = {
  label: 'Vellmora Planning Act 4460',
  url: 'https://laws.example/vellmora/planning-act',
}
const APPEALS_ACT = {
  label: 'Vellmora Planning Act 4465',
  url: 'https://laws.example/vellmora/planning-act-appeals',
}

const SHARED = {
  kind: 'clock',
  version: 1,
  citation: APPEALS_ACT,
  direction: 'after',
  waivable: false,
  overridePolicy: { policy: 'fixed' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  startEvent: 'permit_issued',
} as const

const RULES: ClockRule[] = [
  {
    ...SHARED,
    key: XX_VT_APPEAL_WINDOW,
    label: 'Appeal of the permit',
    clockType: 'filing_window',
    whose: 'third_party',
    length: { unit: 'days', value: 15 },
    consequence: { kind: 'appeal_untimely', text: 'An appeal filed after this date is late.' },
  },
  {
    ...SHARED,
    key: XX_VT_PERMIT_START,
    label: 'Start work under the permit',
    clockType: 'exercise_by',
    whose: 'applicant',
    length: { unit: 'months', value: 12 },
    consequence: { kind: 'none_stated', text: 'The act states no consequence here.' },
  },
]

const STAFF = { type: 'staff_action' as const }

const PERMIT: Lifecycle = {
  key: XX_VT_PERMIT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    { key: 'issued', label: 'Issued', category: 'active' },
    { key: 'closed', label: 'Closed', category: 'closed_approved', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'issue',
      label: 'Issue the permit',
      from: 'submitted',
      to: 'issued',
      action: STAFF,
      actors: ['official'],
      purpose: 'issue',
      citation: PLANNING_ACT,
    },
    {
      key: 'close',
      label: 'Close',
      from: 'issued',
      to: 'closed',
      action: STAFF,
      actors: ['official'],
      purpose: 'close',
    },
    {
      key: 'withdraw',
      label: 'Withdraw',
      from: 'submitted',
      to: 'withdrawn',
      action: STAFF,
      actors: ['official'],
      purpose: 'withdraw',
    },
  ],
}

const release = { type: 'resume_parent', holdKind: XX_VT_STAY, link: XX_VT_APPEAL_OF } as const

const DECIDED_BY_BODY: Pick<LifecycleTransition, 'from' | 'actors' | 'citation' | 'effects'> = {
  from: 'filed',
  actors: [XX_VT_APPEAL_BODY],
  citation: APPEALS_ACT,
  effects: [release],
}

const APPEAL: Lifecycle = {
  key: XX_VT_APPEAL_KEY,
  version: 1,
  caseKind: 'appeal',
  initial: 'lodged',
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    { key: 'filed', label: 'Filed', category: 'open', authority: XX_VT_APPEAL_BODY },
    { key: 'affirmed', label: 'Permit affirmed', category: 'closed_approved', terminal: true },
    { key: 'reversed', label: 'Permit reversed', category: 'closed_other', terminal: true },
    { key: 'dismissed', label: 'Dismissed', category: 'closed_other', terminal: true },
    { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'file',
      label: 'File the appeal',
      from: 'lodged',
      to: 'filed',
      action: STAFF,
      actors: ['official'],
      effects: [{ type: 'suspend_parent', holdKind: XX_VT_STAY, link: XX_VT_APPEAL_OF }],
      citation: APPEALS_ACT,
    },
    {
      ...DECIDED_BY_BODY,
      key: 'decide',
      label: 'Decide the appeal',
      to: { affirm: 'affirmed', reverse: 'reversed' },
      action: { type: 'body_vote', outcomes: ['affirm', 'reverse'] },
    },
    {
      ...DECIDED_BY_BODY,
      key: 'dismiss',
      label: 'Dismiss the appeal',
      to: 'dismissed',
      action: { type: 'body_vote', outcomes: ['dismiss'] },
    },
    {
      key: 'withdraw',
      label: 'Withdraw',
      from: 'filed',
      to: 'withdrawn',
      action: STAFF,
      actors: ['official'],
      purpose: 'withdraw',
      effects: [release],
    },
  ],
}

const STAY: HoldKind = {
  key: XX_VT_STAY,
  label: 'Stayed pending appeal',
  statusLabel: 'Stayed pending appeal',
  pausesClockGroups: [PERMIT_EXERCISE],
  admitsAppeals: true,
  citation: APPEALS_ACT,
}

const APPEAL_OF: LinkKind = {
  key: XX_VT_APPEAL_OF,
  label: 'Appeal of',
  shape: 'child',
  from: 'appeal',
  to: 'application',
  targetsMove: true,
  mayReopen: true,
}

const ROUTE: AppealRoute = {
  key: XX_VT_ROUTE,
  label: 'Appeal of a permit to the appeal body',
  from: { transitions: ['issue'] },
  lifecycle: XX_VT_APPEAL_KEY,
  linkKind: XX_VT_APPEAL_OF,
  openWith: 'file',
  node: null,
  windowRuleKey: XX_VT_APPEAL_WINDOW,
  admittedWhileHeld: true,
  citation: APPEALS_ACT,
}

function boardType(key: string, label: string): BoardType {
  return {
    key,
    function: 'legislative',
    article: 'a',
    label: `Vellmora ${label}`,
    defaultShortName: label,
    shortLabel: label,
    abbreviation: label,
    description: 'Fictional.',
  }
}

export const XX_VT_BOARD_TYPES = [
  boardType('drb', 'Development Review Board'),
  boardType('zoning_board', 'Zoning Board'),
]

const building = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.building_permit')

const CLASSIFICATION: ProceedingClassification = {
  ...(building as ProceedingClassification),
  key: XX_VT_PERMIT_KEY,
  label: 'Zoning permit',
  lifecycleKey: XX_VT_PERMIT_KEY,
  mandatoryRuleKeys: RULES.map((r) => r.key),
  directIssueAllowed: true,
}

const ALL_RULES = [...XX_PACK.manifest.rules, ...RULES]

export const XX_VT_PACK: StatePack = xxPackWith({
  roles: { holds: { appealSuspension: XX_VT_STAY, enforcementSuspension: null } },
  manifest: {
    rules: ALL_RULES,
    boardTypes: [...XX_PACK.manifest.boardTypes, ...XX_VT_BOARD_TYPES],
    classifications: [...XX_PACK.manifest.classifications, CLASSIFICATION],
    lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), PERMIT, APPEAL],
    linkKinds: [...(XX_PACK.manifest.linkKinds ?? []), APPEAL_OF],
    holdKinds: [...(XX_PACK.manifest.holdKinds ?? []), STAY],
    clockGroups: [{ key: PERMIT_EXERCISE, label: 'Permit exercise', rules: [XX_VT_PERMIT_START] }],
    authoritySlots: [
      {
        key: XX_VT_APPEAL_BODY,
        label: 'Appeal body',
        citation: PLANNING_ACT,
        boardTypes: ['drb', 'zoning_board'],
        boundBy: 'town',
      },
    ],
  },
  pack: {
    ruleAreas: [{ title: 'All rules', rules: ALL_RULES }],
    appealRoutes: [...XX_PACK.appealRoutes, ROUTE],
  },
})
