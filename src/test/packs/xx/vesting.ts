import type {
  ClockRule,
  Lifecycle,
  LifecycleTransition,
  LinkKind,
  PackEvent,
  PackRule,
  StatePack,
} from '@/features/packs/schema'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { XX_PACK } from './index'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

const ACT = 'https://laws.example/vellmora/permit-act'

export const XX_VESTING_KEYS = {
  series: 'xx.permit_series',
  siteSpecific: 'xx.site_specific',
  agreement: 'xx.development_agreement',
  seriesOf: 'xx.series_of',
  runsWithLand: 'xx.runs_with_land',
  planApproved: 'xx.plan_approved',
  dormant: 'xx.project_dormant',
  agreementRecorded: 'xx.agreement_recorded',
  lapse: 'xx.bp.lapse',
  reviewDays: 'xx.vest.review_days',
  review: 'xx.vest.review',
  masterPlan: 'xx.master_plan',
} as const

const K = XX_VESTING_KEYS

export const XX_VESTING_MOVES = {
  approvePlan: 'approve_site_plan',
  markDormant: 'mark_dormant',
  recordAgreement: 'record_agreement',
} as const

const ANY_OPEN_STATE = ['submitted', 'under_review', 'decided', 'issued']

function emitting(key: string, label: string, event: string): LifecycleTransition {
  return {
    key,
    label,
    from: ANY_OPEN_STATE,
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: [event],
  }
}

const VESTING_PERMIT: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions,
    emitting(XX_VESTING_MOVES.approvePlan, 'Approve the site-specific plan', K.planApproved),
    emitting(XX_VESTING_MOVES.markDormant, 'Mark the project dormant', K.dormant),
    emitting(
      XX_VESTING_MOVES.recordAgreement,
      'Record the development agreement',
      K.agreementRecorded,
    ),
  ],
}

const EVENTS: PackEvent[] = [
  { key: K.planApproved, label: 'Site-specific plan approved' },
  { key: K.dormant, label: 'Project dormant' },
  { key: K.agreementRecorded, label: 'Development agreement recorded' },
]

const LINKS: LinkKind[] = [
  {
    key: K.seriesOf,
    label: 'Permit in the series of',
    shape: 'vests',
    from: 'application',
    to: 'application',
  },
  {
    key: K.runsWithLand,
    label: 'Rights that run with the land',
    shape: 'vests',
    from: 'application',
    to: 'application',
  },
]

export const XX_VESTING_KINDS: VestingKind[] = [
  {
    key: K.series,
    label: 'Permit series',
    citation: { label: 'Vellmora Permit Act 40', url: ACT },
    fixedBy: [{ event: 'received', on: 'case' }],
    endedBy: [K.dormant],
    settings: ['fee_schedule', 'clock_setting'],
    passesBy: K.seriesOf,
  },
  {
    key: K.siteSpecific,
    label: 'Site-specific vesting plan',
    citation: { label: 'Vellmora Permit Act 41', url: ACT },
    fixedBy: [{ event: K.planApproved, on: 'case' }],
    term: { unit: 'months', value: 36 },
    settings: ['inspection_checklist'],
  },
  {
    key: K.masterPlan,
    label: 'Master plan in the series',
    citation: { label: 'Vellmora Permit Act 44', url: ACT },
    fixedBy: [{ event: K.planApproved, on: { link: K.seriesOf } }],
    settings: ['condition_library'],
  },
  {
    key: K.agreement,
    label: 'Development agreement',
    citation: { label: 'Vellmora Permit Act 42', url: ACT },
    fixedBy: [{ event: K.agreementRecorded, on: 'case' }],
    settings: ['fee_schedule'],
    passesBy: K.runsWithLand,
    runsWithLand: true,
  },
]

export const XX_LAPSE_RULE: ClockRule = {
  kind: 'clock',
  key: K.lapse,
  version: 1,
  label: 'Building permit lapses unless work starts',
  citation: { label: 'Vellmora Permit Act 41(e)', url: ACT },
  clockType: 'exercise_by',
  whose: 'applicant',
  startEvent: 'issued',
  onlyWhen: { fact: 'vesting', kind: K.siteSpecific, status: 'none' },
  length: { unit: 'days', value: 180 },
  direction: 'after',
  consequence: { kind: 'none_stated', text: 'The act states no consequence.' },
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
}

const REVIEW_POLICY = {
  policy: 'delegated_choice' as const,
  range: { min: 5, max: 90 },
  default: 30,
}

const REVIEW_DAYS: PackRule = {
  kind: 'town_setting',
  key: K.reviewDays,
  version: 1,
  label: 'Days to review a completed permit',
  citation: { label: 'Vellmora Permit Act 43', url: ACT },
  unit: 'days',
  overridePolicy: REVIEW_POLICY,
}

export const XX_VESTED_REVIEW_RULE: ClockRule = {
  ...XX_LAPSE_RULE,
  key: K.review,
  label: 'Review the completed permit',
  citation: { label: 'Vellmora Permit Act 43', url: ACT },
  clockType: 'action_due',
  whose: 'official',
  startEvent: 'completed',
  onlyWhen: undefined,
  length: { unit: 'days', fromSetting: K.reviewDays },
  overridePolicy: REVIEW_POLICY,
}

const RULES = [...XX_PACK.manifest.rules, XX_LAPSE_RULE, REVIEW_DAYS, XX_VESTED_REVIEW_RULE]

export const XX_VESTING_PACK: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === VESTING_PERMIT.key ? VESTING_PERMIT : l,
    ),
    events: [...(XX_PACK.manifest.events ?? []), ...EVENTS],
    linkKinds: [...(XX_PACK.manifest.linkKinds ?? []), ...LINKS],
    vestingKinds: XX_VESTING_KINDS,
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
