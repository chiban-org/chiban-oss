import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'

export const NH_ORDER_APPEAL_KEY = 'nh.order_appeal'
export const NH_NOTICE_APPEAL_KEY = 'nh.notice_appeal'
export const NH_BUILDING_ORDER_APPEAL_KEY = 'nh.building_order_appeal'
export const NH_BUILDING_NOTICE_APPEAL_KEY = 'nh.building_notice_appeal'
export const NH_ORDER_APPEAL_OF = 'nh.order_appeal_of'
export const NH_NOTICE_APPEAL_OF = 'nh.notice_appeal_of'

const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }
type Citation = NonNullable<LifecycleTransition['citation']>

const ZONING_ANNUL: Citation = {
  label: 'RSA 676:6',
  url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-6.htm',
}
const BUILDING_ANNUL: Citation = {
  label: 'RSA 155-A:3-d XXV',
  url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-3-d.htm',
}

const STATES: LifecycleState[] = [
  { key: 'lodged', label: 'Lodged', category: 'intake' },
  { key: 'filed', label: 'Filed', category: 'open' },
  { key: 'upheld', label: 'Upheld', category: 'closed_approved', terminal: true },
  { key: 'modified', label: 'Modified', category: 'closed_approved', terminal: true },
  { key: 'annulled', label: 'Annulled', category: 'closed_other', terminal: true },
  { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
]

const FILING: LifecycleTransition = {
  key: 'file',
  label: 'File the appeal',
  from: 'lodged',
  to: 'filed',
  ...STAFF,
}

const UPHOLDING: LifecycleTransition = {
  key: 'decide',
  label: 'Decide the appeal',
  from: 'filed',
  to: { upheld: 'upheld', modified: 'modified' },
  action: { type: 'staff_action', outcomes: ['upheld', 'modified'] },
  actors: ['official'],
  purpose: 'uphold',
}

const WITHDRAWAL: LifecycleTransition = {
  key: 'withdraw',
  label: 'Withdraw',
  from: 'filed',
  to: 'withdrawn',
  purpose: 'withdraw',
  ...STAFF,
}

function annulling(
  citation: Citation,
  effects: LifecycleTransition['effects'],
): LifecycleTransition {
  return {
    key: 'decide_annulled',
    label: 'Annul on appeal',
    from: 'filed',
    to: 'annulled',
    action: { type: 'staff_action', outcomes: ['annulled'] },
    actors: ['official'],
    purpose: 'overturn',
    citation,
    ...(effects === undefined ? {} : { effects }),
  }
}

function appealLifecycle(key: string, label: string, annul: LifecycleTransition): Lifecycle {
  return {
    key,
    version: 1,
    label,
    caseKind: 'appeal',
    initial: 'lodged',
    states: STATES,
    transitions: [FILING, UPHOLDING, annul, WITHDRAWAL],
  }
}

const ORDER_ANNULLED: LifecycleTransition['effects'] = [
  { type: 'move_parent', link: NH_ORDER_APPEAL_OF, transition: 'annul', ifAvailable: true },
  {
    type: 'move_parent',
    link: NH_ORDER_APPEAL_OF,
    transition: 'annul_terminal',
    ifAvailable: true,
  },
]

export const NH_ENFORCEMENT_APPEAL_LIFECYCLES: Lifecycle[] = [
  appealLifecycle(
    NH_ORDER_APPEAL_KEY,
    'Appeal of a cease and desist order',
    annulling(ZONING_ANNUL, ORDER_ANNULLED),
  ),
  appealLifecycle(
    NH_NOTICE_APPEAL_KEY,
    'Appeal of a notice of violation',
    annulling(ZONING_ANNUL, undefined),
  ),
  appealLifecycle(
    NH_BUILDING_ORDER_APPEAL_KEY,
    'Building code appeal of a cease and desist order',
    annulling(BUILDING_ANNUL, ORDER_ANNULLED),
  ),
  appealLifecycle(
    NH_BUILDING_NOTICE_APPEAL_KEY,
    'Building code appeal of a notice of violation',
    annulling(BUILDING_ANNUL, undefined),
  ),
]
