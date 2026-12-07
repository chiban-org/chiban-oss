import type {
  BoardType,
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { XX_BOARD_TYPES } from './determinations'
import { XX_PACK } from './index'
import { XX_PERMIT_LIFECYCLE } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_SITE_PLAN_AUTHORITY = 'xx.site_plan_authority'
export const XX_APPEALS_AUTHORITY = 'xx.appeals_authority'
export const XX_EXAMINER = 'xx.examiner'
export const XX_PLAT_AUTHORITY = 'xx.plat_authority'
export const XX_SITE_PLAN = 'xx.site_plan'
export const XX_EXAMINED = 'xx.examined'
export const XX_PLAT = 'xx.plat'
export const XX_CITY = 'xx.city'
export const XX_ETJ = 'xx.etj'

const VERMONT = {
  label: '24 V.S.A. § 4460',
  url: 'https://legislature.vermont.gov/statutes/section/24/117/04460',
}
const WASHINGTON = {
  label: 'RCW 35.63.130',
  url: 'https://app.leg.wa.gov/RCW/default.aspx?cite=35.63.130',
}
const TEXAS = {
  label: 'Tex. Loc. Gov’t Code § 242.001',
  url: 'https://statutes.capitol.texas.gov/Docs/LG/htm/LG.242.htm',
}

function boardType(key: string, label: string, fn: BoardType['function']): BoardType {
  return {
    key,
    function: fn,
    article: 'a',
    label,
    defaultShortName: label,
    shortLabel: label,
    abbreviation: label,
    description: 'Fictional.',
  }
}

export const SLOT_BOARD_TYPES: BoardType[] = [
  boardType('drb', 'Development Review Board', 'legislative'),
  boardType('planning_commission', 'Planning Commission', 'legislative'),
  boardType('zba', 'Zoning Board of Adjustment', 'legislative'),
  boardType('conservation_commission', 'Conservation Commission', 'advisory'),
  boardType('hearing_examiner', 'Hearing Examiner', 'legislative'),
  boardType('joint_plat_office', 'Joint Plat Office', 'legislative'),
]

const VERMONT_BOARDS = ['drb', 'planning_commission', 'zba']

function townSlot(key: string, label: string, extra: Partial<AuthoritySlot>): AuthoritySlot {
  return { key, label, citation: VERMONT, boardTypes: VERMONT_BOARDS, boundBy: 'town', ...extra }
}

function classification(key: string, label: string): ProceedingClassification {
  const base = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.trade_permit')
  if (base === undefined) throw new TypeError('xx.trade_permit is missing')
  return { ...base, key, label, lifecycleKey: key }
}

function decidedBy(key: string, actor: string): Lifecycle {
  return {
    ...XX_PERMIT_LIFECYCLE,
    key,
    transitions: XX_PERMIT_LIFECYCLE.transitions.map((t) =>
      t.key === 'decide' ? { ...t, actors: [actor] } : t,
    ),
  }
}

function slotPack(
  slots: AuthoritySlot[],
  lifecycle: Lifecycle,
  label: string,
  extra: Partial<StatePack['manifest']> = {},
): StatePack {
  return xxPackWith({
    manifest: {
      boardTypes: [...XX_BOARD_TYPES, ...SLOT_BOARD_TYPES],
      authoritySlots: slots,
      classifications: [...XX_PACK.manifest.classifications, classification(lifecycle.key, label)],
      lifecycles: [...(XX_PACK.manifest.lifecycles ?? []), lifecycle],
      ...extra,
    },
  })
}

export const XX_VERMONT_SLOTS: StatePack = slotPack(
  [
    townSlot(XX_SITE_PLAN_AUTHORITY, 'Site plan authority', {}),
    townSlot(XX_APPEALS_AUTHORITY, 'Appeals authority', {}),
  ],
  decidedBy(XX_SITE_PLAN, XX_SITE_PLAN_AUTHORITY),
  'Site plan',
)

const EXAMINER_EFFECTS = [
  { key: 'recommendation', label: 'Recommendation' },
  { key: 'appealable_decision', label: 'Appealable decision' },
  { key: 'final', label: 'Final decision' },
]

const OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

const examinerMove = (key: string, label: string) => ({
  key,
  label,
  from: 'under_review',
  action: { type: 'staff_action' as const, outcomes: OUTCOMES },
  actors: [XX_EXAMINER],
  purpose: 'decide' as const,
  citation: WASHINGTON,
})

const EXAMINED_MOVES: LifecycleTransition[] = [
  {
    key: 'examiner_ruling',
    label: 'Record the examiner’s recommendation',
    from: 'under_review',
    action: { type: 'staff_action', outcomes: OUTCOMES },
    actors: [XX_EXAMINER],
    to: 'council_review',
    when: { fact: 'slot', slot: XX_EXAMINER, legalEffect: 'recommendation' },
  },
  {
    ...examinerMove('examiner_decision', 'Record the examiner’s decision'),
    to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
    when: {
      fact: 'atLeast',
      n: 1,
      of: [
        { fact: 'slot', slot: XX_EXAMINER, legalEffect: 'appealable_decision' },
        { fact: 'slot', slot: XX_EXAMINER, legalEffect: 'final' },
      ],
    },
  },
  {
    key: 'council_decide',
    label: 'Council decides',
    from: 'council_review',
    to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
    action: { type: 'staff_action', outcomes: OUTCOMES },
    actors: ['official'],
    purpose: 'decide',
    citation: WASHINGTON,
  },
]

const EXAMINED: Lifecycle = {
  ...XX_PERMIT_LIFECYCLE,
  key: XX_EXAMINED,
  states: [
    ...XX_PERMIT_LIFECYCLE.states,
    { key: 'council_review', label: 'Council review', category: 'open' },
  ],
  transitions: [
    ...XX_PERMIT_LIFECYCLE.transitions.filter((t) => t.key !== 'decide'),
    ...EXAMINED_MOVES,
  ],
}

export const XX_EXAMINER_SLOTS: StatePack = slotPack(
  [
    {
      key: XX_EXAMINER,
      label: 'Hearing examiner',
      citation: WASHINGTON,
      boardTypes: ['hearing_examiner'],
      boundBy: 'town',
      legalEffects: EXAMINER_EFFECTS,
    },
  ],
  EXAMINED,
  'Examined permit',
)

export const XX_PLAT_SLOTS: StatePack = slotPack(
  [
    {
      key: XX_PLAT_AUTHORITY,
      label: 'Plat approval authority',
      citation: TEXAS,
      boardTypes: ['planning_commission', 'joint_plat_office'],
      boundBy: 'town',
      perArea: true,
    },
  ],
  decidedBy(XX_PLAT, XX_PLAT_AUTHORITY),
  'Plat',
  {
    defaultArea: XX_CITY,
    areaKinds: [
      {
        key: XX_CITY,
        label: 'City limits',
        caseKinds: ['application'],
        slots: [XX_PLAT_AUTHORITY],
      },
      {
        key: XX_ETJ,
        label: 'Extraterritorial jurisdiction',
        caseKinds: ['application'],
        slots: [XX_PLAT_AUTHORITY],
      },
    ],
  },
)
