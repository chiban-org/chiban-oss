import type { Lifecycle } from '@/features/packs/schema'

const RSA_91A_4 = 'https://gc.nh.gov/rsa/html/VI/91-A/91-A-4.htm'
const RESPONSE = { label: 'RSA 91-A:4 IV(b)', url: RSA_91A_4 }
const DENIAL = { label: 'RSA 91-A:4 IV(c)', url: RSA_91A_4 }
const ANSWERING = ['open', 'responded', 'awaiting_decision']
const ANSWERED = {
  made_available: 'responded',
  website_reference: 'responded',
  denied: 'responded',
  time_statement: 'awaiting_decision',
}

export const NH_RECORDS_LIFECYCLES: Lifecycle[] = [
  {
    key: 'nh.records_request',
    version: 1,
    caseKind: 'records_request',
    label: 'Right-to-Know request',
    initial: 'open',
    clockRules: ['nh.rtk.response', 'nh.rtk.stated_time'],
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
        citation: DENIAL,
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
