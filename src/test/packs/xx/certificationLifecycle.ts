import type { Lifecycle } from '@/features/packs/schema'
import { XX_BOARD_HEARING_LIFECYCLE } from './hearingLifecycle'
import { XX_SR_CITATION } from './lifecycleRules'
import { XX_REQUEST_KEY } from './operationOfLaw'

export const XX_CERTIFICATION_KEY = 'xx.certification'

export const XX_CERTIFICATION_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_HEARING_LIFECYCLE,
  key: XX_CERTIFICATION_KEY,
  transitions: [
    ...XX_BOARD_HEARING_LIFECYCLE.transitions,
    {
      key: 'request_certification',
      label: 'Request certification',
      from: 'under_review',
      action: {
        type: 'review_request',
        clock: XX_REQUEST_KEY,
        statuses: ['pending', 'certified', 'refused'],
      },
      actors: ['official'],
      purpose: 'request_certification',
    },
    {
      key: 'deemed_approval',
      label: 'Deemed approval',
      from: 'under_review',
      to: 'decided',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      emits: ['final_action_taken'],
      operationOfLaw: {
        clock: XX_REQUEST_KEY,
        trigger: 'on_request_after_elapse',
        effectiveOn: 'request_on',
      },
      citation: XX_SR_CITATION,
    },
  ],
}
