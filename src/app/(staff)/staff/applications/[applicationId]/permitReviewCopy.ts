import { PERIOD_CHANGED_COPY } from '@/features/permitReview/openPeriod'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'

const FUTURE = 'Enter a date that is today or earlier.'

const REFUSALS: Readonly<Record<string, string>> = {
  not_found: 'This permit is no longer on the list. Reload the page.',
  not_issued: 'Only an issued permit is reviewed.',
  no_open_review: 'No review period is open for this permit.',
  period_changed: PERIOD_CHANGED_COPY,
  noncompliance_required: 'Describe what does not comply.',
  facts_required: 'State the facts that show the conditions are permanently satisfied.',
  document_not_found: 'Choose a document filed on this permit.',
  wrong_document:
    'Choose the document itself. A printed letter or a notice proof cannot stand for it.',
  not_non_compliant: 'Only a review that found non-compliance goes to a hearing.',
  meeting_not_found: 'Choose a scheduled meeting.',
  wrong_board: 'Choose a meeting of the board that decided this permit.',
  already_decided: 'The board has already recorded its findings on this review.',
  hearing_changed:
    'The hearing moved to another meeting after this form opened. Reload the permit and record the notice for the new hearing.',
  not_scheduled: 'Schedule the hearing first.',
  meeting_cancelled: 'The meeting for this hearing was cancelled. Schedule the hearing again.',
  notice_deadline_missing:
    'This hearing has no landowner notice deadline. Check that the permit type includes the review hearing notice rule, then schedule the hearing again.',
  notice_missing: 'Record the landowner notice before the board result.',
  notice_late:
    'The landowner notice was sent after the cutoff. Schedule the hearing again and give timely notice.',
  findings_required: "Enter the board's findings.",
  authorization_needs_both_findings:
    'The board may authorize revocation only when it finds the report true and that no steps were taken to comply.',
  not_authorized: 'The board has not authorized revocation for this review.',
  already_acted: "The official's decision is already recorded.",
  transition_forbidden:
    'You may record the decision but not close the permit. Ask someone who can issue permits to record the revocation.',
}

const DATE_FIELDS: Readonly<Record<string, readonly [string, string]>> = {
  before_period: ['reviewedOn', 'Enter a date on or after the start of this review period.'],
  report_before_review: ['reportedOn', 'Enter a report date on or after the review.'],
  copy_not_same_day: [
    'landownerCopiedOn',
    'The landowner must receive the copy on the day the report is delivered.',
  ],
  determined_before_request: ['determinedOn', 'Enter a date on or after the request.'],
  before_report: ['meetingId', 'Choose a meeting on or after the report date.'],
  same_meeting: ['meetingId', 'The hearing is already on that meeting. Choose another meeting.'],
  after_hearing: ['sentOn', 'Enter a date before the hearing.'],
  before_hearing: ['decidedOn', 'Enter the hearing date or later.'],
  before_board: ['actedOn', "Enter a date on or after the board's result."],
}

export function reviewRefusal(error: string, dateField: string): ActionResult {
  if (error === 'future_date') return refuseField(dateField, FUTURE)
  const field = DATE_FIELDS[error]
  if (field !== undefined) return refuseField(field[0], field[1])
  return { ok: false, error: REFUSALS[error] ?? errorCopy(error) }
}

export function standsCopy(nextDueOn: string | null): string {
  return nextDueOn === null
    ? 'The permit stands. The next review period starts when the permit is reinstated.'
    : 'The permit stands and the next period has started.'
}

export function survivedCopy(nextDueOn: string | null): string {
  return `Board's findings recorded. ${standsCopy(nextDueOn)}`
}
