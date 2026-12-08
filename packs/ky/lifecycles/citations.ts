import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

const RESPONSE_WINDOW = { label: 'KRS 65.8825(6)', url: krs(KY_STATUTE_IDS.krs658825) }
const HEARING_ORDER = { label: 'KRS 65.8828', url: krs(KY_STATUTE_IDS.krs658828) }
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
      { type: 'move_parent', link: 'ky.citation_of', transition: 'reopen', ifAvailable: true },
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
    operationOfLaw: { clock: 'ky.ceb.response', trigger: 'on_elapse', effectiveOn: 'fired_on' },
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

export const KY_CITATION_LIFECYCLES: Lifecycle[] = [
  {
    key: 'ky.citation',
    version: 1,
    label: 'Code enforcement board citation',
    caseKind: 'citation',
    initial: 'issued',
    clockRules: ['ky.ceb.response'],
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
