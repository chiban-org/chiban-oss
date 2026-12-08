import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'

type Citation = NonNullable<LifecycleTransition['citation']>

const ORDER_OF = 'nh.order_of'
const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }
const BY_ENGINE = { action: { type: 'staff_action' as const }, actors: ['operation_of_law'] }
const COURT = ['court']
const LIVE = ['issued', 'served', 'answered', 'filed_with_court', 'motion_filed', 'judgment']
const STAY_STATUTE: Citation = {
  label: 'RSA 676:6',
  url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-6.htm',
}

const STATES: LifecycleState[] = [
  { key: 'ready', label: 'Ready to issue', category: 'intake' },
  { key: 'issued', label: 'Issued, not yet served', category: 'active' },
  { key: 'served', label: 'Served', category: 'active' },
  { key: 'answered', label: 'Answered', category: 'active' },
  { key: 'filed_with_court', label: 'Filed with the court clerk', category: 'active' },
  { key: 'motion_filed', label: 'Motion to enforce filed', category: 'active' },
  { key: 'judgment', label: 'Judgment entered', category: 'decided' },
  { key: 'annulled', label: 'Annulled', category: 'closed_other', terminal: true },
  { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
  { key: 'complied', label: 'Complied with', category: 'closed_approved', terminal: true },
]

const COURT_BY_ORDER = {
  type: 'move_parent' as const,
  link: ORDER_OF,
  transition: 'court_by_order',
  ifAvailable: true,
}

const ISSUING: LifecycleTransition[] = [
  {
    key: 'issue_order',
    label: 'Issue the order',
    from: 'ready',
    to: 'issued',
    purpose: 'issue_order',
    effects: [{ type: 'move_parent', link: ORDER_OF, transition: 'record_order' }],
    ...STAFF,
  },
  {
    key: 'discard',
    label: 'Discard the draft',
    from: 'ready',
    to: 'withdrawn',
    purpose: 'discard',
    ...STAFF,
  },
  {
    key: 'record_service',
    label: 'Record service',
    from: LIVE,
    purpose: 'record_service',
    ...STAFF,
  },
  {
    key: 'serve',
    label: 'Complete service',
    from: 'issued',
    to: 'served',
    purpose: 'serve',
    emits: ['order_served'],
    ...STAFF,
  },
  {
    key: 'answer',
    label: 'Record an answer',
    from: ['issued', 'served', 'filed_with_court'],
    to: 'answered',
    purpose: 'answer',
    ...STAFF,
  },
]

const ENDING: LifecycleTransition[] = [
  {
    key: 'annul',
    label: 'Annul on appeal',
    from: LIVE,
    to: 'annulled',
    purpose: 'annul',
    citation: STAY_STATUTE,
    ...BY_ENGINE,
  },
  {
    key: 'annul_terminal',
    label: 'Annul on appeal after the order ended',
    from: ['complied', 'withdrawn'],
    to: 'annulled',
    purpose: 'annul',
    reopens: true,
    citation: STAY_STATUTE,
    ...BY_ENGINE,
  },
  {
    key: 'comply',
    label: 'Complied with',
    from: LIVE,
    to: 'complied',
    purpose: 'comply',
    ...STAFF,
  },
]

function courtMoves(judgmentCitation: Citation): LifecycleTransition[] {
  return [
    {
      key: 'court_filing',
      label: 'Record a court filing',
      from: LIVE,
      to: { filed_with_clerk: 'filed_with_court', motion_to_enforce: 'motion_filed' },
      action: { type: 'court_ruling', outcomes: ['filed_with_clerk', 'motion_to_enforce'] },
      actors: COURT,
      purpose: 'court_filing',
      effects: [COURT_BY_ORDER],
    },
    {
      key: 'enter_judgment',
      label: 'Record the judgment',
      from: LIVE,
      to: { affirmed: 'judgment', modified: 'judgment', annulled: 'annulled' },
      action: { type: 'court_ruling', outcomes: ['affirmed', 'modified', 'annulled'] },
      actors: COURT,
      purpose: 'enter_judgment',
      outcomeEmits: { affirmed: ['judgment_entered'], modified: ['judgment_entered'] },
      effects: [COURT_BY_ORDER],
      citation: judgmentCitation,
    },
  ]
}

function orderLifecycle(key: string, label: string, judgmentCitation: Citation): Lifecycle {
  return {
    key,
    version: 1,
    label,
    caseKind: 'enforcement_order',
    initial: 'ready',
    states: STATES,
    transitions: [...ISSUING, ...courtMoves(judgmentCitation), ...ENDING],
  }
}

export const NH_ORDER_LIFECYCLES: Lifecycle[] = [
  orderLifecycle('nh.zoning_order', 'Cease and desist order for a land use violation', {
    label: 'RSA 676:17-a',
    url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-17-a.htm',
  }),
  orderLifecycle('nh.building_order', 'Cease and desist order for a building code violation', {
    label: 'RSA 155-A:8-b',
    url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-8-b.htm',
  }),
]
