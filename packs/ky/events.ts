import type { PackEvent } from '@/features/packs/schema'

export const KY_MA_EVENTS = {
  recommendationMade: 'ky.recommendation_made',
  recommendationVoted: 'ky.recommendation_voted',
  tieVote: 'ky.commission_tie_vote',
  forwarded: 'ky.forwarded_without_recommendation',
  recommendedApproval: 'ky.recommended_approval',
  recommendedConditions: 'ky.recommended_approval_with_conditions',
  recommendedDisapproval: 'ky.recommended_disapproval',
  transmitted: 'ky.transmitted',
  reviewRequested: 'ky.review_requested',
} as const

export const KY_PACK_EVENTS: PackEvent[] = [
  { key: KY_MA_EVENTS.recommendationMade, label: 'Recommendation made' },
  { key: KY_MA_EVENTS.recommendationVoted, label: 'Commission recommendation voted' },
  { key: KY_MA_EVENTS.tieVote, label: 'Commission tie vote' },
  { key: KY_MA_EVENTS.forwarded, label: 'Forwarded without a recommendation' },
  { key: KY_MA_EVENTS.recommendedApproval, label: 'Commission recommended approval' },
  {
    key: KY_MA_EVENTS.recommendedConditions,
    label: 'Commission recommended approval with conditions',
  },
  { key: KY_MA_EVENTS.recommendedDisapproval, label: 'Commission recommended disapproval' },
  { key: KY_MA_EVENTS.transmitted, label: 'Sent to the legislative body' },
  { key: KY_MA_EVENTS.reviewRequested, label: 'Review by the legislative body requested' },
]
