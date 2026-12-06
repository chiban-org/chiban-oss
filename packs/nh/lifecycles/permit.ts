import {
  type Citation,
  NH_DIRECT_ISSUE_SWITCH,
  nhLifecycle,
  RSA_155A_4,
  staffDecision,
} from '@packs/nh/lifecycles/shared'
import type { Lifecycle } from '@/features/packs/schema'

export const NH_BUILDING_PERMIT_KEY = 'nh.building_permit'
export const NH_PERMIT_KEY = 'nh.permit'

const TOWN_RULE: Citation = { label: 'Town rule', url: null }

function permitLifecycle(key: string, citation: Citation): Lifecycle {
  return nhLifecycle({
    key,
    citation,
    transitions: [
      {
        key: 'start_review',
        label: 'Start review',
        from: 'submitted',
        to: 'under_review',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'complete',
      },
      {
        key: 'complete',
        label: 'Find complete',
        from: 'submitted',
        action: { type: 'completeness' },
        actors: ['official'],
        when: { fact: 'event', event: 'application_completed', occurred: false },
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
      staffDecision(citation),
    ],
  })
}

export const NH_BUILDING_PERMIT_LIFECYCLE = permitLifecycle(NH_BUILDING_PERMIT_KEY, RSA_155A_4)

export const NH_PERMIT_LIFECYCLE = permitLifecycle(NH_PERMIT_KEY, TOWN_RULE)
