import type { LifecycleState, LifecycleTransition } from '@/features/packs/schema'

type Citation = NonNullable<LifecycleTransition['citation']>

const STAFF = { type: 'staff_action' as const }
export const KY_DECISION_OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

export function kyCoreStates(boardKind: string | null): LifecycleState[] {
  const authority = boardKind === null ? {} : { authority: boardKind }
  return [
    { key: 'submitted', label: 'Submitted', category: 'intake', ...authority },
    { key: 'under_review', label: 'Under review', category: 'open', ...authority },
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
}

export function kyDecision(
  action: LifecycleTransition['action'],
  actor: string,
  emits: string[],
  citation: Citation,
): LifecycleTransition {
  return {
    key: 'decide',
    label: 'Decide',
    from: 'under_review',
    to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
    action,
    actors: [actor],
    purpose: 'decide',
    emits,
    citation,
  }
}

export function kyCoreTail(citation: Citation, board?: string): LifecycleTransition[] {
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
      from: ['submitted', 'under_review', 'decided'],
      to: 'withdrawn',
      action: STAFF,
      actors: ['applicant'],
      purpose: 'withdraw',
    },
  ]
}
