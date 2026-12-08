import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import type { Lifecycle } from '@/features/packs/schema'

const RESPONSE = { label: 'KRS 61.880(1)', url: krs(KY_STATUTE_IDS.krs61880) }
const ANSWERING = ['open', 'responded', 'awaiting_decision']
const ANSWERED = {
  made_available: 'responded',
  website_reference: 'responded',
  denied: 'responded',
  time_statement: 'awaiting_decision',
}

export const KY_RECORDS_LIFECYCLES: Lifecycle[] = [
  {
    key: 'ky.records_request',
    version: 1,
    caseKind: 'records_request',
    label: 'Open records request',
    initial: 'open',
    clockRules: ['ky.records.response', 'ky.records.delay'],
    states: [
      { key: 'open', label: 'Open', category: 'open' },
      { key: 'responded', label: 'Responded', category: 'decided' },
      {
        key: 'awaiting_decision',
        label: "Waiting for the town's estimated date",
        category: 'open',
      },
      { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
      {
        key: 'withdrawn',
        label: 'Withdrawn by the requester',
        category: 'closed_other',
        terminal: true,
      },
    ],
    transitions: [
      {
        key: 'respond',
        label: 'Respond',
        from: 'open',
        to: { acknowledged: 'responded', ...ANSWERED },
        action: { type: 'staff_action', outcomes: ['acknowledged', ...Object.keys(ANSWERED)] },
        actors: ['official'],
        purpose: 'respond',
        citation: RESPONSE,
      },
      {
        key: 'follow_up',
        label: 'Follow up the acknowledgement',
        from: 'responded',
        to: ANSWERED,
        action: { type: 'staff_action', outcomes: Object.keys(ANSWERED) },
        actors: ['official'],
        purpose: 'respond',
        citation: RESPONSE,
      },
      {
        key: 'release',
        label: 'Release records',
        from: ANSWERING,
        to: 'responded',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'release',
        citation: RESPONSE,
      },
      {
        key: 'deny',
        label: 'Deny the request',
        from: 'awaiting_decision',
        to: 'responded',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'deny',
        citation: RESPONSE,
      },
      {
        key: 'close',
        label: 'Close the request',
        from: ANSWERING,
        to: 'closed',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'close',
      },
      {
        key: 'withdraw',
        label: 'Record the withdrawal',
        from: ANSWERING,
        to: 'withdrawn',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'withdraw',
      },
    ],
  },
]
