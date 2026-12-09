import { ENFORCEMENT_NOT_ALLOWED_IN_AREA_COPY } from '@/features/areas/areaCopy'
import { ORDER_CONTENT_LABELS } from '@/features/enforcement/labels'
import { NO_ORDER_TEXT } from '@/features/enforcement/orderAvailability'
import { formatCivilDate } from '@/lib/formatDate'
import { errorCopy } from '@/server/actionRunner'
import type { CivilDate } from '@/types/civilDate'
import { COURT_DOCUMENT_MESSAGE, COURT_STEP_DOCUMENT_MESSAGE } from './serviceInputs'

const COPY: Record<string, string> = {
  forbidden: errorCopy('forbidden'),
  invalid: errorCopy('invalid_input'),
  not_found: errorCopy('not_found'),
  empty: 'Enter some text.',
  invalid_transition: 'That step is not available from the current status.',
  not_allowed_in_area: ENFORCEMENT_NOT_ALLOWED_IN_AREA_COPY,
  already_opened: 'A case was already opened from this complaint.',
  reason_required: 'Enter the reason the case is being closed.',
  finding_required:
    'Record a violation finding first. Recording it moves the case to Violation found.',
  stale_version: 'This record changed since you opened it. Reload the page and try again.',
  case_not_investigating: 'The case has to be under investigation before findings can be recorded.',
  findings_invalid: 'Choose open findings that belong to this case.',
  finding_not_open: 'That finding was already withdrawn or marked corrected.',
  finding_in_use:
    'That finding is already in a notice or order, so it cannot be edited. Withdraw it and record a new one instead.',
  split_required:
    'These findings mix building code and other violations. Issue a separate order for each kind.',
  building_code_not_enforced:
    'This town enforces no building code, so a building code finding or order cannot be added to this case.',
  order_not_available: NO_ORDER_TEXT,
  not_a_draft: 'That order has already been issued.',
  case_not_ready: 'The case needs a violation finding before an order can be issued.',
  case_past_orders: 'Orders cannot be issued once the case is in court, resolved, or closed.',
  not_designated:
    'You are not on record as a designated enforcement officer on the issue date. An administrator can add it under Settings, Administration, Enforcement officers.',
  deadline_before_issue: 'The corrective action deadline is before the issue date.',
  notice_required:
    'Send the notice of violation first. An order can be issued only after the notice of violation is sent.',
  counsel_notice_required:
    'Send a notice of violation or a cure notice before referring the case to counsel.',
  hold_active: 'Release the enforcement hold before resolving or closing the case.',
  citation_open:
    'Finish the citation first. A citation still waits for payment or a hearing, or its final order has not been sent.',
  case_closed: 'This case is closed, so this can no longer be changed.',
  stay_not_applicable: 'An appeal does not stop enforcement here, so there is nothing to record.',
  stayed:
    'Enforcement is stayed by an appeal. Notes, photos, service, and answers can still be recorded.',
  order_not_active:
    'That order was annulled, withdrawn, or complied with, so no more court steps can be recorded.',
  date_before_motion: 'The judgment cannot be dated before the motion to enforce.',
  order_not_issued: 'The order has not been issued yet.',
  recipient_not_found: 'That recipient is not on this order.',
  proof_required:
    'Upload the proof first, then choose it here. Proof of service is a return of service, an affidavit of posting, or a newspaper tear sheet.',
  court_document_required: COURT_DOCUMENT_MESSAGE,
  court_step_document_required: COURT_STEP_DOCUMENT_MESSAGE,
  fallback_needs_owner_not_found:
    'Posting and publication are allowed only after the owner of record is marked as not found.',
  server_role_required:
    'Hand delivery needs a server who is a sheriff, deputy sheriff, local police officer, or constable.',
  invalid_outcome: 'That result is not allowed for this role.',
  date_in_future: 'The date cannot be in the future.',
  ground_required: 'Enter the reason for hiding the case.',
  date_out_of_range:
    'The date must be on or after the last step recorded on this case, and not in the future.',
  parcel_not_found: 'No parcel has that number or site address. Check it on the parcel page.',
  parcel_ambiguous: 'More than one parcel matches. Enter the parcel number instead.',
  filing_needs_complete_service:
    'Every required recipient must be served, with proof, before the order is filed with the clerk.',
  motion_required: 'Record the motion to enforce before the judgment.',
  service_incomplete: 'Service is not complete.',
  answer_period_running: 'The answer period is still running.',
  recipient_method_mismatch:
    'Choose who was served. Posting and newspaper publication are the only methods recorded without a recipient.',
  answered: 'An answer was received, so the motion cannot be filed.',
  not_filed_with_clerk: 'File the order with the court clerk first.',
  document_invalid: 'Choose a document that belongs to this case.',
  target_not_found: 'That order or notice does not belong to this case.',
  not_issuing_officer:
    'Only the officer who issued the order or sent the notice can certify imminent peril.',
  appeal_resolved: 'That appeal is already resolved.',
  already_resolved: 'That appeal is already resolved.',
  already_ended: 'That designation has already ended.',
  already_certified: 'Imminent peril is already certified for this appeal.',
  judgment_required: 'A fine needs a recorded court judgment for this case.',
  complaint_not_found: 'That complaint was not found.',
  case_not_open: 'This case has ended, so no more complaints can be attached to it.',
  already_on_case: 'That complaint is already on this case.',
  complaint_case_in_progress:
    'That complaint is on a case that already has work recorded, so it cannot be moved.',
  public_text_required:
    'This case is shown on the public site. Write the public text for that complaint on its own case first.',
  complaint_text_unreviewed:
    'Write the public text for every complaint before showing the case on the public site.',
  no_cure_procedure: 'Choose the cure procedure for this case before sending a cure notice.',
  no_open_findings: 'Choose at least one open finding for the cure notice.',
  unknown_rule: 'This town has no such cure procedure.',
  notice_sent: 'A cure notice was already sent, so the procedure cannot be changed.',
  before_sent: 'The return receipt cannot be dated before the notice was mailed.',
  future_date: 'The date cannot be in the future.',
  no_parcel: 'Link this case to a parcel before placing a development hold.',
  remedy_not_available: 'The cure procedure for this case does not provide that remedy.',
  cure_not_lapsed:
    'The cure period has not run out on that date, or every noticed violation was corrected.',
  already_held: 'This parcel already has an enforcement hold.',
  already_released: 'This hold was already released.',
  after_released: 'This hold was released, so it no longer acts on permits.',
  before_placed: 'The date cannot be before the hold was placed.',
  before_suspension: 'The date cannot be before the permit was suspended under the hold.',
  before_reinstatement:
    'The date cannot be before the permit last went back into force after an appeal or an earlier hold.',
  before_appeal_resolution:
    'The release date cannot be before an appeal on a permit this hold suspends was resolved.',
  findings_open: 'Mark every finding corrected or withdrawn before releasing the hold.',
  balance_due: 'Collect every fine and cost on this case before releasing the hold.',
  not_on_parcel: 'That permit is not on the held parcel.',
  not_issued: 'Only an issued permit can be suspended or revoked under the hold.',
  verification_required:
    'Anonymous intake needs a passing retention check for the version that is running.',
}

type Failure =
  | string
  | { missingContent: string[] }
  | { findingsNotOpen: string[] }
  | { filingLeadUntil: CivilDate }
  | object

function contentLabel(key: string): string {
  return Object.entries(ORDER_CONTENT_LABELS).find(([k]) => k === key)?.[1] ?? key
}

export function enforcementError(error: Failure): string {
  if (typeof error === 'string') return COPY[error] ?? errorCopy(error)
  if ('findingsNotOpen' in error) {
    return `This draft includes findings that were withdrawn or marked corrected: ${error.findingsNotOpen.join('; ')}. Discard the draft and draft a new order.`
  }
  if ('missingContent' in error) {
    const names = error.missingContent.map(contentLabel)
    return `The order is missing: ${names.join(', ')}.`
  }
  if ('filingLeadUntil' in error) {
    return `The motion cannot be filed until ${formatCivilDate(error.filingLeadUntil)}, five days after the order was filed with the clerk.`
  }
  return errorCopy('unknown')
}
