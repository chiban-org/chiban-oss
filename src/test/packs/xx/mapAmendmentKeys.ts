export const XX_MA_LIFECYCLE_KEY = 'xx.map_amendment'

export const XX_MA_COMMISSION = 'xx.ma.commission'
export const XX_MA_TIE = 'xx.ma.tie'
export const XX_MA_LEGISLATIVE = 'xx.ma.legislative'
export const XX_MA_REVIEW_WINDOW = 'xx.ma.review_window'
export const XX_MA_POST_REQUEST = 'xx.ma.post_request_deadline'
export const XX_MA_COURT = 'xx.appeal.map_court'
export const XX_MA_CERTIFICATE = 'xx.ma.certificate'

export const XX_MA_EVENTS = {
  recommendationMade: 'xx.recommendation_made',
  recommendationVoted: 'xx.recommendation_voted',
  tieVote: 'xx.commission_tie_vote',
  forwarded: 'xx.forwarded_without_recommendation',
  recommendedApproval: 'xx.recommended_approval',
  recommendedConditions: 'xx.recommended_approval_with_conditions',
  recommendedDisapproval: 'xx.recommended_disapproval',
  transmitted: 'xx.transmitted',
  reviewRequested: 'xx.review_requested',
} as const

export const XX_MA_COURT_LINK = 'court_petition'
export const XX_MA_APPROVING = ['approved', 'approved_with_conditions'] as const
export const XX_MA_OUTCOMES = ['approved', 'approved_with_conditions', 'denied'] as const
