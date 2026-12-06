import {
  NH_DIRECT_ISSUE_SWITCH,
  nhLifecycle,
  RSA_155A_4,
  staffDecision,
} from '@packs/nh/lifecycles/shared'
import type { Lifecycle } from '@/features/packs/schema'

export const NH_PERMIT_KEY = 'nh.permit'

export const NH_PERMIT_LIFECYCLE: Lifecycle = nhLifecycle({
  key: NH_PERMIT_KEY,
  citation: RSA_155A_4,
  transitions: [
    {
      key: 'complete',
      label: 'Find complete',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'completeness' },
      actors: ['official'],
      purpose: 'complete',
    },
    {
      key: 'issue_at_counter',
      label: 'Issue at the counter',
      from: 'submitted',
      to: 'issued',
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'issue',
      requiresSwitch: NH_DIRECT_ISSUE_SWITCH,
    },
    staffDecision(RSA_155A_4),
  ],
})
