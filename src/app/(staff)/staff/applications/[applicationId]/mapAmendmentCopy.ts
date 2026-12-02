import { boardErrorCopy } from '@/features/boards/errorCopy'

const REFUSALS: Readonly<Record<string, string>> = {
  not_a_map_amendment: 'This application has no legislative body.',
  invalid_state: 'The application is not waiting for this step.',
  hearing_not_held: 'Choose a commission hearing that was held.',
  before_meeting: 'The vote cannot be before the hearing or the meeting.',
  after_commission_deadline:
    'The commission time ran out before this vote, so the case has already gone forward by law. Send it forward without a recommendation.',
  already_recommended: 'The commission recommendation is already recorded.',
  votes_tied: 'The votes are tied. Record a tie instead.',
  votes_not_tied: 'A tie needs as many votes for as against.',
  conditions_mismatch:
    'Enter conditions only for an approval with conditions, and at least one for it.',
  plan_finding_required: 'Choose the finding on the comprehensive plan.',
  evidence_summary_required: 'Summarize the evidence and testimony.',
  findings_required: 'Enter the findings of fact.',
  clock_not_lapsed: 'The commission still has time to recommend.',
  clock_waived: 'The applicant waived the commission time, so the case waits for its vote.',
  no_recommendation: 'Record the commission recommendation, or send the case forward, first.',
  before_recommendation: 'The case cannot be sent before the commission recommendation.',
  already_transmitted: 'The case was already sent to the legislative body.',
  not_transmitted: 'Record that the case was sent to the legislative body first.',
}

export function mapAmendmentRefusal(error: unknown): string {
  if (typeof error !== 'string') return boardErrorCopy(error)
  return REFUSALS[error] ?? boardErrorCopy(error)
}
