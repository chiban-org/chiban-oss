import {
  boardAcceptance,
  boardDecision,
  hearingOpening,
  nhLifecycle,
  RSA_676_3,
  RSA_676_4,
  RSA_676_4_II_B,
  RSA_ZBA_DECISION,
} from '@packs/nh/lifecycles/shared'
import type { Lifecycle } from '@/features/packs/schema'

export const NH_PLANNING_BOARD_KEY = 'nh.planning_board'
export const NH_DESIGN_REVIEW_KEY = 'nh.design_review'
export const NH_ZBA_KEY = 'nh.zba'
export const NH_PB_DECISION_CLOCK = 'nh.pb.decision'

const PLANNING = 'planning_board'
const ZBA = 'zba'

export const NH_PLANNING_BOARD_LIFECYCLE: Lifecycle = nhLifecycle({
  key: NH_PLANNING_BOARD_KEY,
  authority: PLANNING,
  citation: RSA_676_4,
  transitions: [
    boardAcceptance(PLANNING),
    boardDecision({ board: PLANNING, citation: RSA_676_4 }),
    {
      key: 'request_certification',
      label: 'Request certification',
      from: 'under_review',
      action: {
        type: 'review_request',
        clock: NH_PB_DECISION_CLOCK,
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
        clock: NH_PB_DECISION_CLOCK,
        trigger: 'on_request_after_elapse',
        effectiveOn: 'request_on',
      },
      citation: RSA_676_4,
    },
  ],
})

export const NH_DESIGN_REVIEW_LIFECYCLE: Lifecycle = nhLifecycle({
  key: NH_DESIGN_REVIEW_KEY,
  authority: PLANNING,
  citation: RSA_676_4_II_B,
  transitions: [
    boardAcceptance(PLANNING),
    boardDecision({ board: PLANNING, citation: RSA_676_4_II_B }),
  ],
})

export const NH_ZBA_LIFECYCLE: Lifecycle = nhLifecycle({
  key: NH_ZBA_KEY,
  authority: ZBA,
  citation: RSA_676_3,
  transitions: [
    hearingOpening(ZBA),
    boardAcceptance(ZBA),
    boardDecision({ board: ZBA, citation: RSA_ZBA_DECISION, rehearing: true }),
  ],
})
