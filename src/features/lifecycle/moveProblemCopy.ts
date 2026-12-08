import { boardErrorCopy } from '@/features/boards/errorCopy'
import { vocabularyProblemCopy } from '@/features/lifecycle/vocabulary'

const PROBLEMS: Readonly<Record<string, string>> = {
  not_a_map_amendment: 'This application has no legislative body.',
  invalid_state: 'The application is not waiting for this step.',
  hearing_not_held: 'Choose a commission hearing that was held.',
  before_meeting: 'The vote cannot be before the hearing or the meeting.',
  vote_not_at_meeting:
    'The date of the vote must be the date of the meeting where the commission voted. Choose that meeting.',
  before_tie: 'A vote breaking the tie cannot be dated before the tie vote.',
  after_commission_deadline:
    'The commission time ran out before this vote, so the case has already gone forward by law. Send it forward without a recommendation.',
  already_recommended: 'The commission recommendation is already recorded.',
  votes_tied: 'The votes are tied. Record a tie instead.',
  votes_not_tied: 'A tie needs as many votes for as against.',
  motion_failed: 'The motion did not carry. Record a vote with more votes for it than against.',
  conditions_mismatch:
    'Enter conditions only for an approval with conditions, and at least one for it.',
  plan_finding_required: 'Choose the finding on the comprehensive plan.',
  evidence_summary_required: 'Summarize the evidence and testimony.',
  findings_required: 'Enter the findings of fact.',
  clock_not_lapsed: 'The commission still has time to recommend.',
  clock_waived: 'The applicant waived the commission time, so the case waits for its vote.',
  no_recommendation: 'Record the commission recommendation, or send the case forward, first.',
  before_recommendation: 'The date cannot be before the commission recommendation.',
  already_transmitted: 'The case was already sent to the legislative body.',
  not_transmitted: 'Record that the case was sent to the legislative body first.',
  before_transmittal: 'The vote cannot be before the case was sent to the legislative body.',
  after_deadline:
    'The 90 days for the legislative body ran out before this vote, so the recommendation stands.',
  already_acted: 'The legislative action is already recorded.',
  majority_of_entire_body_required:
    'Overriding the recommendation, or adopting after a tie, needs a majority of the entire body.',
  path_inconsistent:
    'An action that differs from the recommendation cannot be recorded as adopting it.',
  basis_inconsistent:
    'An action that differs from the recommendation cannot be recorded as adopting it.',
  no_change: 'Change the date, start time or place of the council hearing to move it.',
  held_on_other_date:
    'Record the council hearing as held on its scheduled date. If it met on another date, move the hearing to that date first.',
  own_hearing_missing: 'Choose the council hearing, and record it as held on or before the vote.',
  votes_inconsistent: 'The votes do not fit the size of the body or the action.',
  appeal_filed:
    'An appeal was filed against the outcome by operation of law, so it cannot be replaced.',
  application_closed:
    'The application was withdrawn or closed after the outcome became final by operation of law, so a council vote cannot replace that outcome.',
  fees_incomplete: 'Fees due at approval are not paid.',
  approval_fees_paid:
    'A payment is recorded against the fees assessed on the approval this replaces. Refund or move that payment first, then record this again.',
  no_request:
    'The legislative body acts on this case only after someone asks it to review the recommendation. Record the review request first.',
  before_request:
    'The legislative body vote cannot be before the request for its review was filed.',
  no_review_window: 'This case has no period for asking the legislative body to review it.',
  request_late:
    'The request was filed after the last day to ask for review, so the recommendation is final.',
  already_requested: 'A review request is already recorded.',
  document_not_found: 'Choose a document filed on this application.',
  before_petition: 'The ruling cannot be dated before the court petition was filed.',
  already_ruled: "The court's ruling on this petition is already recorded.",
  election_version_out_of_range:
    'Choose a version in force between the vesting date and the decision.',
  election_not_opted_in: 'This vesting right does not allow a later version.',
  election_not_vested: 'Nothing on this application vests that setting.',
  election_record_not_active: 'Choose a vesting right that is still in force.',
  election_choice_invalid: 'Choose one version for each setting.',
  election_fees_incomplete:
    'The fee under that version cannot be worked out yet. Issue the abutter list or enter what the fee needs first.',
}

const FIELD_PREFIX = 'field_required:'

export function moveProblemCopy(code: string): string {
  const vocabulary = vocabularyProblemCopy(code)
  if (vocabulary !== undefined) return vocabulary
  if (code.startsWith(FIELD_PREFIX)) {
    const field = code.slice(FIELD_PREFIX.length).replaceAll('_', ' ')
    return `Enter ${field}.`
  }
  return PROBLEMS[code] ?? boardErrorCopy(code)
}
