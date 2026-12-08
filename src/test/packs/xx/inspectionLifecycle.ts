import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'

const OFFICIAL = ['official']
const OPEN = ['requested', 'scheduled']
const RECORDED: NonNullable<LifecycleTransition['effects']>[number] = {
  type: 'emit_on_parent',
  event: 'inspection_recorded',
}

export const XX_INSPECTION_LIFECYCLES: Lifecycle[] = [
  {
    key: 'xx.inspection',
    version: 1,
    caseKind: 'inspection',
    initial: 'requested',
    states: [
      { key: 'requested', label: 'Requested', category: 'intake' },
      { key: 'scheduled', label: 'Scheduled', category: 'open' },
      { key: 'passed', label: 'Passed', category: 'closed_approved', terminal: true },
      { key: 'failed', label: 'Failed', category: 'closed_other', terminal: true },
      { key: 'cancelled', label: 'Cancelled', category: 'closed_other', terminal: true },
    ],
    transitions: [
      {
        key: 'book',
        label: 'Schedule the inspection',
        from: OPEN,
        to: 'scheduled',
        action: { type: 'staff_action' },
        actors: OFFICIAL,
        purpose: 'book',
      },
      {
        key: 'cancel',
        label: 'Cancel the inspection',
        from: OPEN,
        to: 'cancelled',
        action: { type: 'staff_action', outcomes: ['requester', 'staff'] },
        actors: ['official', 'applicant'],
        purpose: 'cancel',
      },
      {
        key: 'cancel_for_permit',
        label: 'Cancel with the permit',
        from: OPEN,
        to: 'cancelled',
        action: {
          type: 'staff_action',
          outcomes: ['permit_suspended', 'permit_expired', 'permit_closed'],
        },
        actors: ['operation_of_law'],
        purpose: 'cancel_for_permit',
      },
      {
        key: 'record_pass',
        label: 'Record a pass',
        from: 'scheduled',
        to: 'passed',
        action: { type: 'inspection_result', outcomes: ['passed'] },
        actors: OFFICIAL,
        purpose: 'record_result',
        effects: [RECORDED, { type: 'emit_on_parent', event: 'inspection_passed' }],
      },
      {
        key: 'record_fail',
        label: 'Record a failure',
        from: 'scheduled',
        to: 'failed',
        action: { type: 'inspection_result', outcomes: ['failed'] },
        actors: OFFICIAL,
        purpose: 'record_result',
        effects: [RECORDED],
      },
    ],
  },
]
