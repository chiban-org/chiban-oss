import type { DecisionOutcome } from '@/features/packs/schema'

export const RECOMMENDATION_RESULTS = [
  'approve',
  'approve_with_conditions',
  'disapprove',
  'tie',
  'none',
] as const
export type RecommendationResult = (typeof RECOMMENDATION_RESULTS)[number]
export type RecordedResult = Exclude<RecommendationResult, 'none'>
export type DecidingResult = Exclude<RecommendationResult, 'tie' | 'none'>

export const NONE_REASONS = ['lapsed', 'tie_unbroken'] as const
export type NoneReason = (typeof NONE_REASONS)[number]

export const PLAN_FINDINGS = [
  'agrees_with_plan',
  'existing_zoning_inappropriate',
  'major_changes_unanticipated',
] as const
export type PlanFinding = (typeof PLAN_FINDINGS)[number]

export const LEGISLATIVE_RESULTS = ['adopted', 'adopted_with_conditions', 'denied'] as const
export type LegislativeResult = (typeof LEGISLATIVE_RESULTS)[number]

export const LEGISLATIVE_PATHS = [
  'adopted_recommendation',
  'commission_record',
  'own_hearing',
] as const
export type LegislativePath = (typeof LEGISLATIVE_PATHS)[number]

const RECOMMENDATION_OUTCOMES: Readonly<Record<DecidingResult, DecisionOutcome>> = {
  approve: 'approved',
  approve_with_conditions: 'approved_with_conditions',
  disapprove: 'denied',
}

const LEGISLATIVE_OUTCOMES: Readonly<Record<LegislativeResult, DecisionOutcome>> = {
  adopted: 'approved',
  adopted_with_conditions: 'approved_with_conditions',
  denied: 'denied',
}

export function isDecidingResult(result: RecommendationResult): result is DecidingResult {
  return result !== 'tie' && result !== 'none'
}

export function nodeOutcomeOfRecommendation(result: DecidingResult): DecisionOutcome {
  return RECOMMENDATION_OUTCOMES[result]
}

export function nodeOutcomeOfLegislative(result: LegislativeResult): DecisionOutcome {
  return LEGISLATIVE_OUTCOMES[result]
}
