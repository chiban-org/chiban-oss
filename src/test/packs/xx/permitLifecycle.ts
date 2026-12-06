import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_PERMIT_KEY = 'xx.permit'
export const XX_BOARD_KEY = 'xx.board'
export const XX_DIRECT_ISSUE_SWITCH = 'xx.direct_issue'

const cited = { citation: XX_SR_CITATION }
const STAFF = { type: 'staff_action' as const }
const DECISION_OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

export const XX_CORE_SHAPED_STATES: LifecycleState[] = [
  { key: 'submitted', label: 'Submitted', category: 'intake' },
  { key: 'under_review', label: 'Under review', category: 'open' },
  { key: 'decided', label: 'Decided', category: 'decided' },
  { key: 'issued', label: 'Issued', category: 'active', portalLabel: 'Issued' },
  { key: 'suspended', label: 'Suspended', category: 'active', portalLabel: 'Suspended' },
  { key: 'closed', label: 'Closed', category: 'closed_approved', terminal: true },
  { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
  {
    key: 'withdrawn',
    label: 'Withdrawn',
    category: 'closed_other',
    terminal: true,
    portalLabel: 'Withdrawn',
  },
  {
    key: 'expired',
    label: 'Expired',
    category: 'closed_other',
    terminal: true,
    portalLabel: 'Expired',
  },
]

export const XX_CORE_SHAPED_TAIL: LifecycleTransition[] = [
  {
    key: 'refuse_at_intake',
    label: 'Refuse at intake',
    from: 'submitted',
    to: 'denied',
    action: STAFF,
    actors: ['official'],
    purpose: 'refuse',
    ...cited,
  },
  {
    key: 'issue',
    label: 'Issue',
    from: 'decided',
    to: 'issued',
    action: STAFF,
    actors: ['official'],
    purpose: 'issue',
  },
  {
    key: 'close',
    label: 'Close',
    from: 'issued',
    to: 'closed',
    action: STAFF,
    actors: ['official'],
    purpose: 'close',
  },
  {
    key: 'revoke',
    label: 'Revoke',
    from: 'issued',
    to: 'closed',
    action: STAFF,
    actors: ['official'],
    purpose: 'revoke',
  },
  {
    key: 'suspend',
    label: 'Suspend',
    from: 'issued',
    to: 'suspended',
    action: STAFF,
    actors: ['official', 'operation_of_law'],
    purpose: 'suspend',
  },
  {
    key: 'resume',
    label: 'Resume',
    from: 'suspended',
    to: 'issued',
    action: STAFF,
    actors: ['official', 'operation_of_law'],
    purpose: 'resume',
    effects: [{ type: 'restore_review_period' }],
  },
  {
    key: 'close_suspended',
    label: 'Close a suspended permit',
    from: 'suspended',
    to: 'closed',
    action: STAFF,
    actors: ['official'],
    purpose: 'close',
  },
  {
    key: 'expire',
    label: 'Expire',
    from: ['decided', 'issued'],
    to: 'expired',
    action: STAFF,
    actors: ['operation_of_law'],
    purpose: 'expire',
  },
  {
    key: 'withdraw',
    label: 'Withdraw',
    from: ['submitted', 'under_review', 'decided'],
    to: 'withdrawn',
    action: STAFF,
    actors: ['official'],
    purpose: 'withdraw',
  },
  {
    key: 'withdraw_by_applicant',
    label: 'Withdraw by the applicant',
    from: ['submitted', 'under_review', 'decided'],
    to: 'withdrawn',
    action: STAFF,
    actors: ['applicant'],
    purpose: 'withdraw',
  },
]

export const XX_PERMIT_LIFECYCLE: Lifecycle = {
  key: XX_PERMIT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: XX_CORE_SHAPED_STATES,
  transitions: [
    {
      key: 'complete',
      label: 'Find complete',
      from: 'submitted',
      to: 'under_review',
      action: { type: 'completeness' },
      actors: ['official'],
      purpose: 'complete',
      emits: ['application_completed'],
    },
    {
      key: 'issue_at_counter',
      label: 'Issue at the counter',
      from: 'submitted',
      to: 'issued',
      action: STAFF,
      actors: ['official'],
      purpose: 'issue',
      requiresSwitch: XX_DIRECT_ISSUE_SWITCH,
    },
    {
      key: 'decide',
      label: 'Decide',
      from: 'under_review',
      to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
      action: { type: 'staff_action', outcomes: DECISION_OUTCOMES },
      actors: ['official'],
      purpose: 'decide',
      emits: ['final_action_taken'],
      ...cited,
    },
    {
      key: 'notify_incomplete',
      label: 'Notify of an incomplete application',
      from: 'submitted',
      action: { type: 'letter' },
      actors: ['official'],
      purpose: 'notify_incomplete',
      emits: ['incomplete_notice_sent'],
    },
    ...XX_CORE_SHAPED_TAIL,
  ],
}
