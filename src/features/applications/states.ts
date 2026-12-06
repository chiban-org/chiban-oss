import type { StateCategory } from '@/features/packs/schema/stateCategories'

export const CORE_STATES = [
  'draft',
  'submitted',
  'under_review',
  'decided',
  'issued',
  'closed',
  'denied',
  'withdrawn',
  'expired',
  'suspended',
] as const

export type CoreState = (typeof CORE_STATES)[number]

export const TERMINAL_STATES: readonly CoreState[] = ['closed', 'denied', 'withdrawn', 'expired']

export function isCoreState(state: string): state is CoreState {
  return CORE_STATES.some((s) => s === state)
}

export const CORE_STATE_CATEGORY: Readonly<Record<CoreState, StateCategory>> = {
  draft: 'intake',
  submitted: 'intake',
  under_review: 'open',
  decided: 'decided',
  issued: 'active',
  suspended: 'active',
  closed: 'closed_approved',
  denied: 'closed_denied',
  withdrawn: 'closed_other',
  expired: 'closed_other',
}

const CATEGORY_CORE_EQUIVALENT: Readonly<Record<StateCategory, CoreState>> = {
  intake: 'submitted',
  open: 'under_review',
  decided: 'decided',
  active: 'issued',
  closed_approved: 'closed',
  closed_denied: 'denied',
  closed_other: 'withdrawn',
}

export function coreEquivalentOf(
  state: string,
  category: StateCategory,
  pinned: boolean,
): CoreState {
  if (!isCoreState(state)) return CATEGORY_CORE_EQUIVALENT[category]
  if (!pinned || CORE_STATE_CATEGORY[state] === category) return state
  return CATEGORY_CORE_EQUIVALENT[category]
}

export function isTerminalState(state: string): boolean {
  return TERMINAL_STATES.some((terminal) => terminal === state)
}

export const STATE_LABELS: Record<CoreState, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under review',
  decided: 'Decided',
  issued: 'Issued',
  closed: 'Closed',
  denied: 'Denied',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
  suspended: 'Suspended',
}

export const CORE_TRANSITIONS: Record<CoreState, readonly CoreState[]> = {
  draft: ['submitted', 'withdrawn'],
  submitted: ['under_review', 'issued', 'denied', 'withdrawn'],
  under_review: ['decided', 'denied', 'withdrawn'],
  decided: ['issued', 'expired', 'withdrawn', 'closed'],
  issued: ['closed', 'expired', 'suspended'],
  suspended: ['issued', 'closed'],
  closed: [],
  denied: [],
  withdrawn: [],
  expired: [],
}

export function isTransitionAllowed(
  from: string,
  to: CoreState,
  workflow: { allowsDirectIssue: boolean; closesOn?: string },
): boolean {
  if (!isCoreState(from) || !CORE_TRANSITIONS[from].includes(to)) return false
  if (from === 'decided' && to === 'closed') return workflow.closesOn === 'final_action'
  if (from === 'decided' && to === 'issued') return workflow.closesOn !== 'final_action'
  return !(from === 'submitted' && to === 'issued' && !workflow.allowsDirectIssue)
}
