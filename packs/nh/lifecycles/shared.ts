import type { Lifecycle, LifecycleState, LifecycleTransition } from '@/features/packs/schema'

export const NH_DIRECT_ISSUE_SWITCH = 'nh.direct_issue'

const SUSPENDED_LABEL = 'Suspended by appeal (RSA 676:6)'
const STAFF = { type: 'staff_action' as const }
const DECISION_OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

export interface Citation {
  label: string
  url: string | null
}

export const RSA_155A_4 = {
  label: 'RSA 155-A:4 IX',
  url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-4.htm',
}
export const RSA_676_4 = {
  label: 'RSA 676:4 I(c)',
  url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-4.htm',
}
export const RSA_676_4_II_B = {
  label: 'RSA 676:4 II(b)',
  url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-4.htm',
}
export const RSA_ZBA_DECISION = {
  label: 'RSA 674:33 I(a), IV(a), VIII; RSA 677:3 II; RSA 676:3',
  url: 'https://gc.nh.gov/rsa/html/LXIV/674/674-33.htm',
}
export const RSA_676_3 = {
  label: 'RSA 676:3',
  url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-3.htm',
}

export function nhStates(authority?: string): LifecycleState[] {
  const board = authority === undefined ? {} : { authority }
  return [
    { key: 'submitted', label: 'Submitted', category: 'intake', ...board },
    { key: 'under_review', label: 'Under review', category: 'open', ...board },
    { key: 'decided', label: 'Decided', category: 'decided' },
    { key: 'issued', label: 'Issued', category: 'active', portalLabel: 'Issued' },
    {
      key: 'suspended',
      label: SUSPENDED_LABEL,
      category: 'active',
      portalLabel: SUSPENDED_LABEL,
    },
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

export function nhTail(citation: Citation, board?: string): LifecycleTransition[] {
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

export function staffDecision(citation: Citation): LifecycleTransition {
  return {
    key: 'decide',
    label: 'Decide',
    from: 'under_review',
    to: { approved: 'decided', approved_with_conditions: 'decided', denied: 'denied' },
    action: { type: 'staff_action', outcomes: DECISION_OUTCOMES },
    actors: ['official'],
    purpose: 'decide',
    emits: ['final_action_taken'],
    citation,
  }
}

export interface BoardDecisionOptions {
  board: string
  citation: Citation
  rehearing?: boolean
}

export function boardDecision(options: BoardDecisionOptions): LifecycleTransition {
  const { board, citation, rehearing = false } = options
  const rehearingTargets = { rehearing_granted: 'decided', rehearing_denied: 'denied' }
  return {
    key: 'decide',
    label: 'Decide',
    from: 'under_review',
    to: {
      approved: 'decided',
      approved_with_conditions: 'decided',
      denied: 'denied',
      ...(rehearing ? rehearingTargets : {}),
    },
    action: {
      type: 'body_vote',
      outcomes: [...DECISION_OUTCOMES, ...(rehearing ? Object.keys(rehearingTargets) : [])],
      defeatedMotionOutcomes: ['denied', ...(rehearing ? ['rehearing_denied'] : [])],
    },
    actors: [board],
    purpose: 'decide',
    emits: ['board_vote', 'final_action_taken'],
    citation,
  }
}

export function boardAcceptance(board: string): LifecycleTransition {
  return {
    key: 'accept',
    label: 'Accept',
    from: 'submitted',
    to: 'under_review',
    action: { type: 'body_vote', outcomes: ['accepted'], uncounted: true },
    actors: [board],
    purpose: 'accept',
    emits: ['application_accepted'],
  }
}

export function hearingOpening(board: string): LifecycleTransition {
  return {
    key: 'open_hearing',
    label: 'Open the hearing',
    from: 'submitted',
    to: 'under_review',
    action: { type: 'hearing' },
    actors: [board],
    purpose: 'open_hearing',
    emits: ['application_accepted'],
  }
}

export interface LifecycleParts {
  key: string
  authority?: string
  transitions: LifecycleTransition[]
  citation: Citation
}

export function nhLifecycle(parts: LifecycleParts): Lifecycle {
  return {
    key: parts.key,
    version: 1,
    caseKind: 'application',
    initial: 'submitted',
    states: nhStates(parts.authority),
    transitions: [...parts.transitions, ...nhTail(parts.citation, parts.authority)],
  }
}
