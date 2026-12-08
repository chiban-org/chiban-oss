import { VOCABULARY_STEP_PAYLOAD_KEYS } from '@/features/lifecycle/vocabulary/keys'
import { BODY_VOTE_PAYLOAD_KEYS } from './bodyVoteParams'
import { HEARING_PAYLOAD_KEYS } from './hearingStep'
import { NOTICE_PAYLOAD_KEYS } from './noticeStep'
import type { StepTypeKey } from './params'

export const STEP_PAYLOAD_KEYS: Record<StepTypeKey, readonly string[]> = {
  staff_action: ['acted_on', 'outcome', 'note'],
  completeness: ['completed_on', 'note'],
  body_vote: BODY_VOTE_PAYLOAD_KEYS,
  hearing: HEARING_PAYLOAD_KEYS,
  notice: NOTICE_PAYLOAD_KEYS,
  transmittal: ['sent_on', 'recipient', 'document_id'],
  letter: ['sent_on', 'document_id'],
  service: ['served_on', 'method', 'served_party'],
  payment: ['paid_on', 'amount_cents', 'reference'],
  court_ruling: ['outcome', 'ruled_on', 'court', 'docket'],
  review_request: [
    'requested_on',
    'requested_by',
    'requester_name',
    'status',
    'document_id',
    'note',
    'decided_on',
  ],
  inspection_result: ['outcome', 'inspected_on', 'inspection_id', 'note'],
  record_lapse: ['lapsed_on', 'note'],
  elect_version: ['elected_on', 'choices'],
  party_binding: [
    'bound_on',
    'party_name',
    'party_license',
    'licensed_through',
    'party_email',
    'consents',
    'note',
  ],
  ...VOCABULARY_STEP_PAYLOAD_KEYS,
}
