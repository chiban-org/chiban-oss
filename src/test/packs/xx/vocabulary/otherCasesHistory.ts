import type {
  FactCondition,
  Lifecycle,
  LifecycleTransition,
  StatePack,
} from '@/features/packs/schema'
import { XX_CITATION } from '../citation'
import { XX_PERMIT_KEY } from '../permitLifecycle'

export const XX_SPLIT_APPROVED = 'xx.split_approved'
export const DISTURBED_AREA = 'disturbed_area'

const PERMIT_ACT_41 = {
  label: 'Vellmora Permit Act 41',
  url: 'https://laws.example/vellmora/permit-act',
}
const CODE_ACT_8 = { label: 'Vellmora Code Act 8', url: 'https://laws.example/vellmora/code-act' }
const RECORDS_ACT_5 = {
  label: 'Vellmora Records Act 5',
  url: 'https://laws.example/vellmora/records-act',
}

export const REPEAT_RESPONDENT: FactCondition = {
  fact: 'history',
  match: 'respondent',
  kinds: ['citation'],
  where: { event: 'citation_issued' },
  within: { months: 12 },
  count: { gte: 1 },
}

export const PRIOR_ORDER_TO_AN_OWNER: FactCondition = {
  fact: 'history',
  match: 'respondent',
  kinds: ['enforcement_order'],
  count: { gte: 1 },
}

export const ANY_ON_PARCEL: FactCondition = {
  fact: 'history',
  match: 'parcel',
  kinds: ['application'],
  count: { gte: 1 },
}

export const OPEN_ON_PARCEL: FactCondition = {
  fact: 'history',
  match: 'parcel',
  kinds: ['application'],
  where: { inCategory: ['open'] },
  count: { gte: 1 },
}

export const NONE_OPEN_ON_PARCEL: FactCondition = {
  fact: 'history',
  match: 'parcel',
  kinds: ['application'],
  where: { inCategory: ['open'] },
  count: { lte: 0 },
}

export const SPLIT_NEXT_DOOR: FactCondition = {
  fact: 'history',
  match: 'adjacent_parcel',
  kinds: ['application'],
  where: { event: XX_SPLIT_APPROVED },
  toleranceFt: 0,
  count: { gte: 1 },
}

export const FREQUENT_REQUESTER: FactCondition = {
  fact: 'history',
  match: 'requester',
  kinds: ['records_request'],
  within: { months: 6 },
  count: { gte: 3 },
}

export const DISTURBED_OVER_LIMIT: FactCondition = {
  fact: 'sum',
  quantity: DISTURBED_AREA,
  match: 'parcel',
  kinds: ['application'],
  gte: 5000,
}

const STAFF = { type: 'staff_action' } as const

function check(key: string, from: string, when: FactCondition, citation = PERMIT_ACT_41) {
  return { key, label: key, from, action: STAFF, actors: ['official'], when, citation }
}

const PERMIT_ADDED: LifecycleTransition[] = [
  {
    key: 'strike_completion',
    label: 'Strike the completeness finding',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    effects: [{ type: 'supersede', transitions: ['complete'] }],
  },
  {
    key: 'approve_split',
    label: 'Approve the lot split',
    from: 'under_review',
    action: STAFF,
    actors: ['official'],
    emits: [XX_SPLIT_APPROVED],
  },
  {
    key: 'record_disturbance',
    label: 'Record the disturbed area',
    from: 'under_review',
    action: {
      type: 'staff_action',
      extraFields: [
        { key: DISTURBED_AREA, label: 'Disturbed area (sq ft)', type: 'integer', required: true },
      ],
    },
    actors: ['official'],
  },
  { ...check('start_work', 'under_review', NONE_OPEN_ON_PARCEL), label: 'Start work' },
  check('check_any_on_parcel', 'under_review', ANY_ON_PARCEL),
  check('check_open_on_parcel', 'under_review', OPEN_ON_PARCEL),
  check('check_split_next_door', 'under_review', SPLIT_NEXT_DOOR),
  check('check_disturbance', 'under_review', DISTURBED_OVER_LIMIT),
]

function withAdded(key: string, added: LifecycleTransition[]) {
  return (l: Lifecycle): Lifecycle =>
    l.key === key ? { ...l, transitions: [...l.transitions, ...added] } : l
}

const base = XX_CITATION.manifest

const LIFECYCLES = (base.lifecycles ?? [])
  .map(withAdded(XX_PERMIT_KEY, PERMIT_ADDED))
  .map(withAdded('xx.citation', [check('check_repeat', 'issued', REPEAT_RESPONDENT, CODE_ACT_8)]))
  .map(withAdded('xx.order', [check('check_prior_order', 'issued', PRIOR_ORDER_TO_AN_OWNER)]))
  .map(
    withAdded('xx.records_request', [
      check('check_frequent', 'open', FREQUENT_REQUESTER, RECORDS_ACT_5),
    ]),
  )

export const XX_HISTORY_PACK: StatePack = {
  ...XX_CITATION,
  manifest: {
    ...base,
    lifecycles: LIFECYCLES,
    events: [...(base.events ?? []), { key: XX_SPLIT_APPROVED, label: 'Lot split approved' }],
  },
}
