import type { LifecycleState, LifecycleTransition, OnlyWhen } from '@/features/packs/schema'

export type LifecycleCitation = NonNullable<LifecycleTransition['citation']>

export const ME_DIRECT_ISSUE_SWITCH = 'me.direct_issue'
export const ME_SSW_COMPLETENESS_KEY = 'me.ssw.completeness'

const STAFF = { type: 'staff_action' as const }
export const DECISION_OUTCOMES = ['approved', 'approved_with_conditions', 'denied']
export const DECISION_TARGETS = {
  approved: 'decided',
  approved_with_conditions: 'decided',
  denied: 'denied',
}

const COMPLETENESS_NOTICE_BOUND: OnlyWhen = {
  fact: 'atLeast',
  n: 1,
  of: [
    { fact: 'clock', clock: ME_SSW_COMPLETENESS_KEY, status: 'running' },
    { fact: 'clock', clock: ME_SSW_COMPLETENESS_KEY, status: 'elapsed' },
    { fact: 'clock', clock: ME_SSW_COMPLETENESS_KEY, status: 'met' },
  ],
}

const NOTIFY_INCOMPLETE: LifecycleTransition = {
  key: 'notify_incomplete',
  label: 'Notify of an incomplete application',
  from: 'submitted',
  action: { type: 'letter' },
  actors: ['official'],
  purpose: 'notify_incomplete',
  emits: ['incomplete_notice_sent'],
  when: COMPLETENESS_NOTICE_BOUND,
}

export const ME_CORE_STATES: LifecycleState[] = [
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

export function meCoreTail(citation: LifecycleCitation, board?: string): LifecycleTransition[] {
  return [
    {
      key: 'refuse_at_intake',
      label: 'Refuse at intake',
      from: 'submitted',
      to: 'denied',
      action: STAFF,
      actors: board === undefined ? ['official'] : ['official', board],
      purpose: 'refuse',
      citation,
    },
    ...(board === undefined
      ? []
      : [
          {
            key: 'refuse_under_review',
            label: 'Refuse under review',
            from: 'under_review',
            to: 'denied',
            action: STAFF,
            actors: ['official'],
            purpose: 'refuse' as const,
            citation,
          },
        ]),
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
      from: ['issued', 'suspended'],
      to: 'closed',
      action: STAFF,
      actors: ['official', 'operation_of_law'],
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
      from: ['submitted', 'under_review'],
      to: 'withdrawn',
      action: STAFF,
      actors: ['applicant'],
      purpose: 'withdraw',
    },
  ]
}

export function meStaffIntake(
  citation: LifecycleCitation,
  incompleteNotice: boolean,
): LifecycleTransition[] {
  return [
    {
      key: 'start_review',
      label: 'Start review',
      from: 'submitted',
      to: 'under_review',
      action: STAFF,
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
      action: STAFF,
      actors: ['official'],
      purpose: 'issue',
      requiresSwitch: ME_DIRECT_ISSUE_SWITCH,
    },
    {
      key: 'decide',
      label: 'Decide',
      from: 'under_review',
      to: DECISION_TARGETS,
      action: { type: 'staff_action', outcomes: DECISION_OUTCOMES },
      actors: ['official'],
      purpose: 'decide',
      emits: ['final_action_taken'],
      citation,
    },
    ...(incompleteNotice ? [NOTIFY_INCOMPLETE] : []),
  ]
}
