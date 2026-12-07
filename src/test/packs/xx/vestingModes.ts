import type { Lifecycle, LifecycleTransition, PackEvent, StatePack } from '@/features/packs/schema'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'
import { XX_VESTED_REVIEW_RULE, XX_VESTING_PACK } from './vesting'

const ACT = 'https://laws.example/vellmora/permit-act'

export const XX_MODE_KEYS = {
  developmentFee: 'xx.development_fee',
  tentativeMap: 'xx.tentative_map',
  feeWindow: 'xx.fee_window',
  developmentApproved: 'xx.development_approved',
  tentativeMapApproved: 'xx.tentative_map_approved',
  feesLocked: 'xx.fees_locked',
  quantityField: 'dwelling_units',
} as const

const K = XX_MODE_KEYS

export const XX_MODE_MOVES = {
  approveDevelopment: 'approve_development',
  approveTentativeMap: 'approve_tentative_map',
  lockFees: 'lock_fees',
} as const

const ANY_OPEN_STATE = ['submitted', 'under_review', 'decided', 'issued']

const APPROVE_DEVELOPMENT: LifecycleTransition = {
  key: XX_MODE_MOVES.approveDevelopment,
  label: 'Approve the development and its dwelling units',
  from: ANY_OPEN_STATE,
  action: {
    type: 'body_vote',
    outcomes: ['approved'],
    uncounted: true,
    extraFields: [
      { key: K.quantityField, label: 'Dwelling units approved', type: 'integer', required: true },
    ],
  },
  actors: ['official'],
  emits: [K.developmentApproved],
}

function staffEmitting(key: string, label: string, event: string): LifecycleTransition {
  return {
    key,
    label,
    from: ANY_OPEN_STATE,
    action: { type: 'staff_action' },
    actors: ['official'],
    emits: [event],
  }
}

const MODE_MOVES: LifecycleTransition[] = [
  APPROVE_DEVELOPMENT,
  staffEmitting(
    XX_MODE_MOVES.approveTentativeMap,
    'Approve the tentative map',
    K.tentativeMapApproved,
  ),
  staffEmitting(XX_MODE_MOVES.lockFees, 'Lock the fee schedule', K.feesLocked),
]

const EVENTS: PackEvent[] = [
  { key: K.developmentApproved, label: 'Development approved' },
  { key: K.tentativeMapApproved, label: 'Tentative map approved' },
  { key: K.feesLocked, label: 'Fee schedule locked' },
]

export const XX_MODE_KINDS: VestingKind[] = [
  {
    key: K.developmentFee,
    label: 'Development fee units',
    citation: { label: 'Vellmora Permit Act 45', url: ACT },
    fixedBy: [{ event: K.developmentApproved, on: 'case' }],
    settings: ['fee_schedule'],
    modes: { fee_schedule: { mode: 'vested_quantity', quantityField: K.quantityField } },
  },
  {
    key: K.tentativeMap,
    label: 'Tentative map fees',
    citation: { label: 'Vellmora Permit Act 46', url: ACT },
    fixedBy: [{ event: K.tentativeMapApproved, on: 'case' }],
    settings: ['fee_schedule'],
    modes: { fee_schedule: { mode: 'lower_of' } },
  },
  {
    key: K.feeWindow,
    label: 'Fee schedule window',
    citation: { label: 'Vellmora Permit Act 47', url: ACT },
    fixedBy: [{ event: K.feesLocked, on: 'case' }],
    settings: ['fee_schedule'],
    modes: { fee_schedule: { mode: 'window', length: { unit: 'months', value: 24 } } },
  },
]

const base = XX_VESTING_PACK.manifest

function withoutFees(kind: VestingKind): VestingKind {
  const settings = kind.settings.filter((s) => s !== 'fee_schedule')
  return { ...kind, settings: settings.length > 0 ? settings : ['condition_library'] }
}

function withModeMoves(l: Lifecycle): Lifecycle {
  return l.key === XX_PERMIT_KEY ? { ...l, transitions: [...l.transitions, ...MODE_MOVES] } : l
}

export const XX_MODES_PACK: StatePack = xxPackWith({
  manifest: {
    rules: base.rules,
    lifecycles: (base.lifecycles ?? []).map(withModeMoves),
    events: [...(base.events ?? []), ...EVENTS],
    linkKinds: base.linkKinds,
    vestingKinds: [...(base.vestingKinds ?? []).map(withoutFees), ...XX_MODE_KINDS],
  },
  pack: { ruleAreas: XX_VESTING_PACK.ruleAreas },
})

export const XX_TEXAS_PACK: StatePack = xxPackWith({
  manifest: {
    rules: base.rules,
    lifecycles: base.lifecycles,
    events: base.events,
    linkKinds: base.linkKinds,
    vestingKinds: base.vestingKinds,
    neverVest: ['fee_schedule'],
  },
  pack: { ruleAreas: XX_VESTING_PACK.ruleAreas },
})

function withLowerClock(kind: VestingKind): VestingKind {
  return kind.settings.includes('clock_setting')
    ? { ...kind, modes: { clock_setting: { mode: 'lower_of' } } }
    : kind
}

export const XX_LOWER_CLOCK_PACK: StatePack = xxPackWith({
  manifest: {
    rules: base.rules,
    lifecycles: base.lifecycles,
    events: base.events,
    linkKinds: base.linkKinds,
    vestingKinds: (base.vestingKinds ?? []).map(withLowerClock),
  },
  pack: { ruleAreas: XX_VESTING_PACK.ruleAreas },
})

const SCOPED_REVIEW = {
  ...XX_VESTED_REVIEW_RULE,
  length: { ...XX_VESTED_REVIEW_RULE.length, scope: 'application_type' as const },
}

const SCOPED_RULES = base.rules.map((r) => (r.key === SCOPED_REVIEW.key ? SCOPED_REVIEW : r))

export const XX_LOWER_SCOPED_CLOCK_PACK: StatePack = xxPackWith({
  manifest: {
    rules: SCOPED_RULES,
    lifecycles: base.lifecycles,
    events: base.events,
    linkKinds: base.linkKinds,
    vestingKinds: (base.vestingKinds ?? []).map(withLowerClock),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: SCOPED_RULES }] },
})
