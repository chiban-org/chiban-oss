import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'

const TOWN_RULE = { label: 'Town rule', url: null }
const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }
const BY_ENGINE = { action: { type: 'staff_action' as const }, actors: ['operation_of_law'] }

const TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'investigate',
    label: 'Start the investigation',
    from: 'intake',
    to: 'investigating',
    purpose: 'investigate',
    ...STAFF,
  },
  {
    key: 'find_violation',
    label: 'Record a violation',
    from: 'investigating',
    to: 'violation_found',
    purpose: 'find_violation',
    ...STAFF,
  },
  {
    key: 'return_to_investigation',
    label: 'Return to investigation',
    from: 'violation_found',
    to: 'investigating',
    purpose: 'return_to_investigation',
    ...STAFF,
  },
  {
    key: 'clear',
    label: 'Find no violation',
    from: ['investigating', 'violation_found'],
    to: 'no_violation',
    purpose: 'clear',
    citation: TOWN_RULE,
    ...STAFF,
  },
  {
    key: 'record_order',
    label: 'Record the issued order',
    from: ['violation_found', 'order_issued'],
    to: 'order_issued',
    purpose: 'record_order',
    ...BY_ENGINE,
  },
  {
    key: 'court_by_order',
    label: 'Take the order to court',
    from: 'order_issued',
    to: 'in_court',
    purpose: 'court_by_order',
    ...BY_ENGINE,
  },
  {
    key: 'enter_court',
    label: 'Refer to court',
    from: 'violation_found',
    to: 'in_court',
    purpose: 'enter_court',
    ...STAFF,
  },
  {
    key: 'resolve',
    label: 'Resolve',
    from: ['violation_found', 'order_issued', 'in_court'],
    to: 'resolved',
    purpose: 'resolve',
    citation: TOWN_RULE,
    ...STAFF,
  },
  {
    key: 'close',
    label: 'Close',
    from: ['no_violation', 'resolved'],
    to: 'closed',
    purpose: 'close',
    ...STAFF,
  },
  {
    key: 'close_shell',
    label: 'Close the complaint shell',
    from: 'intake',
    to: 'closed',
    purpose: 'close_shell',
    ...STAFF,
  },
  {
    key: 'send_notice',
    label: 'Send a notice of violation',
    from: ['violation_found', 'order_issued', 'in_court', 'resolved'],
    purpose: 'send_notice',
    action: { type: 'letter' },
    actors: ['official'],
  },
  {
    key: 'send_cure_notice',
    label: 'Send a cure notice',
    from: ['violation_found', 'order_issued'],
    purpose: 'send_cure_notice',
    emits: ['cure_notice_sent'],
    action: { type: 'letter' },
    actors: ['official'],
  },
  {
    key: 'file_civil_action',
    label: 'Record a civil action',
    from: ['violation_found', 'order_issued', 'in_court'],
    purpose: 'file_civil_action',
    action: { type: 'court_ruling', outcomes: ['filed'] },
    actors: ['official'],
  },
]

export const XX_ENFORCEMENT_LIFECYCLES: Lifecycle[] = [
  {
    key: 'xx.enforcement',
    version: 1,
    label: 'Enforcement case',
    caseKind: 'enforcement_case',
    initial: 'intake',
    states: [
      { key: 'intake', label: 'Received', category: 'intake' },
      { key: 'investigating', label: 'Under investigation', category: 'open' },
      { key: 'violation_found', label: 'Violation found', category: 'open' },
      { key: 'no_violation', label: 'No violation found', category: 'decided' },
      { key: 'order_issued', label: 'Order issued', category: 'active' },
      { key: 'in_court', label: 'In court', category: 'active' },
      { key: 'resolved', label: 'Resolved', category: 'decided' },
      { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
    ],
    transitions: TRANSITIONS,
  },
]

export const XX_CASE_REOPEN: LifecycleTransition = {
  key: 'reopen',
  label: 'Reopen on a timely citation response',
  from: ['resolved', 'closed'],
  to: 'violation_found',
  purpose: 'reopen',
  reopens: true,
  citation: {
    label: 'Vellmora Code Board Act 5',
    url: 'https://laws.example/vellmora/code-board-act',
  },
  ...BY_ENGINE,
}

export function withCaseReopen(lifecycles: readonly Lifecycle[]): Lifecycle[] {
  return lifecycles.map((l) =>
    l.caseKind === 'enforcement_case'
      ? { ...l, transitions: [...l.transitions, XX_CASE_REOPEN] }
      : l,
  )
}
