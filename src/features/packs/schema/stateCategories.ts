export const STATE_CATEGORIES = [
  'intake',
  'open',
  'decided',
  'active',
  'closed_approved',
  'closed_denied',
  'closed_other',
] as const
export type StateCategory = (typeof STATE_CATEGORIES)[number]

export const TERMINAL_CATEGORIES = ['closed_approved', 'closed_denied', 'closed_other'] as const
