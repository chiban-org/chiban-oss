import type { Lifecycle, LifecycleTransition, LinkKind } from '@/features/packs/schema'

const CODE_BOARD_ACT = 'https://laws.example/vellmora/code-board-act'
const RESPONSE_WINDOW = { label: 'Vellmora Code Board Act 5', url: CODE_BOARD_ACT }
const HEARING_ORDER = { label: 'Vellmora Code Board Act 6', url: CODE_BOARD_ACT }
const RESPONDED = { paid: 'paid', hearing_requested: 'hearing_requested' }
const RESPONSE = {
  action: { type: 'staff_action' as const, outcomes: Object.keys(RESPONDED) },
  actors: ['official'],
  purpose: 'respond' as const,
  emits: ['citation_responded'],
}
const STAFF = { action: { type: 'staff_action' as const }, actors: ['official'] }

const TRANSITIONS: LifecycleTransition[] = [
  { key: 'respond', label: 'Record the response', from: 'issued', to: RESPONDED, ...RESPONSE },
  {
    key: 'respond_late',
    label: 'Record a timely response after the default order',
    from: 'final_order',
    to: RESPONDED,
    ...RESPONSE,
    lateEntry: true,
    reopens: true,
    citation: RESPONSE_WINDOW,
    effects: [
      { type: 'supersede', transitions: ['default'] },
      { type: 'move_parent', link: 'xx.citation_of', transition: 'reopen', ifAvailable: true },
    ],
  },
  {
    key: 'default',
    label: 'Final order by default',
    from: 'issued',
    to: 'final_order',
    action: { type: 'staff_action' },
    actors: ['operation_of_law'],
    emits: ['final_order_entered'],
    operationOfLaw: {
      clock: 'xx.enf.citation_response',
      trigger: 'on_elapse',
      effectiveOn: 'fired_on',
    },
    citation: RESPONSE_WINDOW,
  },
  {
    key: 'schedule_hearing',
    label: 'Schedule the hearing',
    from: 'hearing_requested',
    purpose: 'schedule_hearing',
    emits: ['citation_hearing_scheduled'],
    ...STAFF,
  },
  {
    key: 'enter_order',
    label: 'Enter the hearing order',
    from: 'hearing_requested',
    to: 'final_order',
    action: { type: 'staff_action', outcomes: ['upheld', 'dismissed', 'no_appearance'] },
    actors: ['official'],
    purpose: 'enter_order',
    emits: ['final_order_entered'],
    citation: HEARING_ORDER,
  },
  {
    key: 'withdraw',
    label: 'Withdraw the citation',
    from: ['issued', 'hearing_requested'],
    to: 'withdrawn',
    purpose: 'withdraw',
    ...STAFF,
  },
]

export const XX_CITATION_LIFECYCLES: Lifecycle[] = [
  {
    key: 'xx.citation',
    version: 1,
    label: 'Code board citation',
    caseKind: 'citation',
    initial: 'issued',
    clockRules: ['xx.enf.citation_response'],
    states: [
      {
        key: 'issued',
        label: 'Issued, waiting for payment or a hearing request',
        category: 'open',
      },
      { key: 'paid', label: 'Paid', category: 'closed_approved', terminal: true },
      { key: 'hearing_requested', label: 'Hearing requested', category: 'open' },
      {
        key: 'final_order',
        label: 'Final order entered',
        category: 'closed_other',
        terminal: true,
      },
      { key: 'withdrawn', label: 'Withdrawn', category: 'closed_other', terminal: true },
    ],
    transitions: TRANSITIONS,
  },
]

export const XX_CITATION_LINK_KINDS: LinkKind[] = [
  {
    key: 'xx.citation_of',
    label: 'Citation of',
    shape: 'child',
    from: 'citation',
    to: 'enforcement_case',
    mayReopen: true,
  },
]
