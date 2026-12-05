import type { StepTypeKey } from './params'

export const STEP_PAYLOAD_KEYS: Record<StepTypeKey, readonly string[]> = {
  staff_action: ['acted_on', 'outcome', 'note'],
  completeness: ['completed_on', 'note'],
  body_vote: [
    'outcome',
    'voted_on',
    'motion',
    'votes_for',
    'votes_against',
    'votes_abstain',
    'votes_recused',
    'findings',
    'conditions',
  ],
  hearing: ['hearing_id', 'held_on'],
  notice: ['notice_set_id', 'given_on'],
  transmittal: ['sent_on', 'recipient', 'document_id'],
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
  ],
  inspection_result: ['outcome', 'inspected_on', 'inspection_id', 'note'],
}
