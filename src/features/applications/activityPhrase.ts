import { proximityAgency } from '@/features/abutters/agencies'
import { amendPhrase } from '@/features/applications/amendChanges'
import { APPROVED } from '@/features/applications/statusText'
import {
  type CertificationOutcome,
  certificationActivity,
} from '@/features/boards/certificationWords'
import { packDeterminations } from '@/features/determinations/declared'
import { gateByKey } from '@/features/gates/registry'
import { NEUTRAL_AGENCY_LABEL } from '@/features/packs/neutralPackText'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export const ACTIVITY_PHRASES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    'application.create': 'Started the application',
    'application.counter_intake': 'Taken at the counter',
    'application.incomplete_notice': 'Sent an incomplete application notice',
    'application.paper_attestation': 'Recorded that the applicant signed the attestation on paper',
    'application.amend': 'Amended the application',
    'application.substep': 'Changed the workflow step',
    'application.note_added': 'Added a staff note',
    'application.document_item.link': 'Filed a document for a required item',
    'application.document_item.unlink': 'Removed a document from a required item',
    'application.document_item.waiver_request': 'Asked to waive a required document',
    'application.document_item.waiver_withdraw': 'Withdrew a request to waive a document',
    'application.document_item.accept': 'Accepted a required item without the document',
    'application.document_item.accept_undo': 'Undid accepting an item without the document',
    'abutters.applicant_parcels.set': "Set the applicant's parcels for the abutter list",
    'appeal.record': 'Recorded an appeal',
    'appeal.resolve': 'Resolved an appeal',
    'board.acceptance_meeting.set': 'Set the acceptance meeting',
    'board.final_approval.record': 'Recorded final approval',
    'board.regional_impact.record': 'Recorded the board regional impact finding',
    'board.reliance.link': 'Linked a variance this application relies on',
    'board.reliance.unlink': 'Removed the link to a variance this application relied on',
    'board.terminate_unpaid_notice_costs': 'Ended the application for unpaid notice costs',
    'board.completeness.accepted': 'Recorded the board accepting the application as complete',
    'board.completeness.not_accepted': 'Recorded the board finding the application incomplete',
    'building.code_edition.record': 'Recorded the building code edition',
    'building.mark_complete': 'Marked the application complete',
    'census.classified': 'Classified the permit for the Census report',
    'certificate.issue': 'Issued the certificate of occupancy',
    'clock.extension': 'Extended a deadline',
    'clock.waiver': 'Waived a deadline',
    'clock.renewal': 'Renewed a deadline',
    'clock.tolling': 'Paused a deadline',
    'clock.statutory_exception': 'Recorded a statutory exception to a deadline',
    'clock.statutory_floor': 'Applied the statutory minimum to a deadline',
    'condition.apply': 'Applied a condition',
    'condition.status': 'Changed the status of a condition',
    'decision.record': 'Recorded the decision',
    'decision.file': 'Filed the decision',
    'decision.documents': 'Attached the decision documents',
    'fee_override.create': 'Overrode a fee',
    'fees.assess': 'Assessed fees',
    'fees.restriction_fees_cleared': "Took the refunded clerk's fee off the application",
    'gate.override': 'Overrode a gate',
    'gate.override_revoke': 'Revoked a gate override',
    'gate.statutory_exception': 'Recorded a statutory exception to a gate',
    'hearing.schedule': 'Scheduled a hearing',
    'permit_review.compliant': 'Recorded a compliant permit review',
    'permit_review.not_compliant': 'Recorded a permit review finding non-compliance',
    'permit_review.satisfied': 'Recorded the permit conditions as permanently satisfied',
    'permit_review.hearing_scheduled': 'Scheduled the permit review hearing',
    'permit_review.hearing_notice': 'Recorded the landowner notice of the permit review hearing',
    'permit_review.board_result': "Recorded the board's findings on the permit review",
    'permit_review.revoked': 'Revoked the permit after the board review',
    'permit_review.not_revoked': 'Recorded the decision not to revoke the permit',
    'follow_up.filing.record': 'Recorded a land use follow-up filing',
    'follow_up.restriction.amend': 'Recorded an amended land use restriction',
    'follow_up.release.record': 'Recorded the release of a land use restriction certificate',
    'hearing.continue': 'Continued a hearing',
    'hearing.held': 'Recorded a hearing as held',
    'hearing.properly_noticed': 'Recorded a hearing as properly noticed',
    'permit.correct': 'Corrected the permit',
    'regional_impact.determine': 'Decided whether the project has regional impact',
    'regional_impact.notice': 'Recorded a regional impact notice',
    'review.assign': 'Assigned a reviewer',
    'review.unassign': 'Removed a reviewer',
    'review.comment': 'Added a review comment',
    'review.sign_off': 'Signed off a review',
    'review.board_assign': 'Sent the application to a board for comment',
    'review.board_withdraw': 'Withdrew a request for board comment',
    'review.board_comment': 'Added a board comment',
    'roster.professional.add': 'Added a professional to the application',
  }),
)

const CERTIFICATION_ACTIONS: ReadonlyMap<string, CertificationOutcome> = new Map([
  ['board.certification.pending', 'pending'],
  ['board.certification.certified', 'certified'],
  ['board.certification.refused', 'refused'],
])

const UNKNOWN_PHRASE = 'Changed the record'

export interface DeclaredState {
  label: string
  category: StateCategory
}

const STATE_PHRASES: ReadonlyMap<string, string> = new Map([
  ['draft', 'Draft'],
  ['submitted', 'Submitted'],
  ['under_review', 'Under review'],
  ['decided', 'Decided'],
  ['issued', 'Issued'],
  ['closed', 'Closed'],
  ['denied', 'Denied'],
  ['withdrawn', 'Withdrawn'],
  ['expired', 'Expired'],
  ['suspended', 'Suspended'],
])

function field(after: unknown, key: string): unknown {
  return typeof after === 'object' && after !== null
    ? new Map(Object.entries(after)).get(key)
    : undefined
}

function stateWord(
  state: unknown,
  board: boolean,
  declared: ReadonlyMap<string, DeclaredState> | undefined,
): string | undefined {
  if (typeof state !== 'string') return undefined
  const found = declared?.get(state)
  if (found !== undefined) return !board && found.category === 'decided' ? APPROVED : found.label
  return !board && state === 'decided' ? APPROVED : STATE_PHRASES.get(state)
}

function overridePhrase(after: unknown): string {
  const key = field(after, 'gateKey')
  const reason = field(after, 'reason')
  const label = typeof key === 'string' ? gateByKey(key)?.label : undefined
  const named = label === undefined ? 'Overrode a gate' : `Overrode a gate: ${label}`
  return typeof reason === 'string' && reason.trim() !== ''
    ? `${named}. Reason: ${reason.trim()}`
    : named
}

export function determinationActivity(after: unknown): string | null {
  const key = field(after, 'key')
  if (typeof key !== 'string') return null
  return packDeterminations().find((d) => d.key === key)?.activityPhrase ?? null
}

export function activityPhrase(
  action: string,
  after: unknown,
  board = true,
  declaredStates?: ReadonlyMap<string, DeclaredState>,
): string {
  if (action === 'gate.override') return overridePhrase(after)
  if (action === 'application.transition') {
    const label = stateWord(field(after, 'state'), board, declaredStates)
    return label === undefined
      ? 'Moved the application to a new status'
      : `Moved the application to ${label}`
  }
  if (action === 'application.amend') return amendPhrase(field(after, 'changes'))
  if (action === 'application.responsible_staff') {
    return field(after, 'responsibleUserId') === null
      ? 'Cleared who is responsible'
      : 'Changed who is responsible'
  }
  if (action === 'determination.record') return determinationActivity(after) ?? UNKNOWN_PHRASE
  if (action === 'board.des_determination.record') {
    return `Recorded the ${proximityAgency()?.shortLabel ?? NEUTRAL_AGENCY_LABEL} determination`
  }
  const certification = CERTIFICATION_ACTIONS.get(action)
  if (certification !== undefined) return certificationActivity(certification)
  return ACTIVITY_PHRASES.get(action) ?? UNKNOWN_PHRASE
}
