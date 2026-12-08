import type {
  AppealRoute,
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
} from '@/features/packs/schema'

const ORDER_APPEAL_OF = 'xx.order_appeal_of'
const NOTICE_APPEAL_OF = 'xx.notice_appeal_of'
const ORDER_ACT = {
  label: 'Vellmora Enforcement Act 3',
  url: 'https://laws.example/vellmora/enforcement-act',
}

const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }
const ANNUL_CITATION = ORDER_ACT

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

function annulling(effects: LifecycleTransition['effects']): LifecycleTransition {
  return {
    key: 'decide_annulled',
    label: 'Annul on appeal',
    from: 'filed',
    to: 'annulled',
    action: { type: 'staff_action', outcomes: ['annulled'] },
    actors: ['official'],
    purpose: 'overturn',
    citation: ANNUL_CITATION,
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

export const XX_ORDER_APPEAL_LIFECYCLES: Lifecycle[] = [
  appealLifecycle(
    'xx.order_appeal',
    'Appeal of an order to stop',
    annulling([
      { type: 'move_parent', link: ORDER_APPEAL_OF, transition: 'annul', ifAvailable: true },
      {
        type: 'move_parent',
        link: ORDER_APPEAL_OF,
        transition: 'annul_terminal',
        ifAvailable: true,
      },
    ]),
  ),
  appealLifecycle('xx.notice_appeal', 'Appeal of a notice of violation', annulling(undefined)),
]

export const XX_ORDER_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'xx.order_appeal',
    label: 'Vellmora Enforcement Act 3',
    from: { transitions: ['issue_order'] },
    lifecycle: 'xx.order_appeal',
    linkKind: ORDER_APPEAL_OF,
    openWith: 'file',
    node: null,
    windowRuleKey: null,
    citation: ORDER_ACT,
  },
  {
    key: 'xx.notice_appeal',
    label: 'Vellmora Enforcement Act 3',
    from: { transitions: ['send_notice'] },
    lifecycle: 'xx.notice_appeal',
    linkKind: NOTICE_APPEAL_OF,
    openWith: 'file',
    node: null,
    windowRuleKey: null,
    citation: ORDER_ACT,
  },
]
