export const CLOSURES_REVOKING_APPROVAL: readonly string[] = [
  'revoked_on_appeal',
  'revoked_under_hold',
  'revoked_on_review',
]

export const CLOSURES_ENDING_REVIEW: readonly string[] = ['notice_costs_unpaid']

export type ClosureReason =
  | 'final_inspection_passed'
  | 'certificate_of_occupancy'
  | 'not_accepted_incomplete'
  | 'notice_costs_unpaid'
  | 'issuance'
  | 'revoked_on_appeal'
  | 'revoked_under_hold'
  | 'final_action'
  | 'revoked_on_review'
