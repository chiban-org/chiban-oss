import type { BoardKind } from '@/features/packs/schema/boards'

export const APPEAL_NODE_KINDS = [
  'administrative_decision',
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
  'board_appeal',
  'rehearing_motion',
  'rehearing_outcome',
  'court_petition',
] as const
export type AppealNodeKind = (typeof APPEAL_NODE_KINDS)[number]

export interface AppealRouteWhen {
  outcome?: 'granted' | 'denied'
  linkedComponent?: boolean
  finalReviewBoard?: BoardKind
  significant?: boolean
  originalOutcome?: 'granted' | 'denied'
  label: string
}

export interface AppealRoute {
  from: AppealNodeKind
  when?: AppealRouteWhen
  excludedClassifications?: readonly string[]
  to: AppealNodeKind
  windowRuleKey: string | null
  windowStartsFrom?: 'appellant_notice_receipt'
  citation: { label: string; url: string }
}
