import { vocabularySteps, withVocabulary } from '@/features/lifecycle/vocabulary'
import { VOCABULARY_STEP_KEYS } from '@/features/lifecycle/vocabulary/keys'
import { PARTY_BINDING } from '@/features/slots/partyStep'
import { BODY_VOTE, COURT_RULING, INSPECTION_RESULT } from './decisionSteps'
import { ELECT_VERSION } from './electVersion'
import { HEARING } from './hearingStep'
import { NOTICE } from './noticeStep'
import type { StepTypeKey } from './params'
import { RECORD_LAPSE } from './recordLapse'
import { LETTER, PAYMENT, SERVICE, TRANSMITTAL } from './recordSteps'
import { COMPLETENESS, REVIEW_REQUEST, STAFF_ACTION } from './staffSteps'
import type { StepTypeDef } from './types'

const CORE_STEP_TYPES = {
  staff_action: STAFF_ACTION,
  completeness: COMPLETENESS,
  body_vote: BODY_VOTE,
  hearing: HEARING,
  notice: NOTICE,
  transmittal: TRANSMITTAL,
  letter: LETTER,
  service: SERVICE,
  payment: PAYMENT,
  court_ruling: COURT_RULING,
  review_request: REVIEW_REQUEST,
  inspection_result: INSPECTION_RESULT,
  record_lapse: RECORD_LAPSE,
  elect_version: ELECT_VERSION,
  party_binding: PARTY_BINDING,
}

export const STEP_TYPES: Record<StepTypeKey, StepTypeDef> = withVocabulary(
  CORE_STEP_TYPES,
  VOCABULARY_STEP_KEYS,
  vocabularySteps,
)
