import type { z } from 'zod'
import { VOCABULARY_STEP_KEYS, type VocabularyStepKey } from '@/features/lifecycle/vocabulary/keys'
import type { StepAction, StepTypeKey } from './params'
import type { StepTypeDef } from './types'

const VOCABULARY_SAMPLES = Object.fromEntries(
  VOCABULARY_STEP_KEYS.map((type) => [type, { type }]),
) as Record<VocabularyStepKey, StepAction>

export const FULL_PARAMS: Record<StepTypeKey, StepAction> = {
  ...VOCABULARY_SAMPLES,
  staff_action: { type: 'staff_action', outcomes: ['grant'] },
  completeness: { type: 'completeness' },
  body_vote: {
    type: 'body_vote',
    outcomes: ['grant', 'deny'],
    findings: true,
    conditions: true,
    venue: 'held_hearing',
    bodySize: true,
    basis: {
      choices: [{ value: 'own_hearing', label: 'Own hearing' }],
      heldHearingChoice: 'own_hearing',
    },
    overrideAgainst: ['recommend'],
  },
  hearing: { type: 'hearing' },
  notice: { type: 'notice' },
  transmittal: { type: 'transmittal' },
  letter: { type: 'letter' },
  service: { type: 'service', methods: ['hand', 'mail'] },
  payment: { type: 'payment' },
  court_ruling: { type: 'court_ruling', outcomes: ['upheld', 'reversed'] },
  review_request: { type: 'review_request' },
  inspection_result: { type: 'inspection_result', outcomes: ['passed', 'failed'] },
  record_lapse: { type: 'record_lapse', clocks: ['xx.clock'] },
  elect_version: { type: 'elect_version', settings: ['fee_schedule'] },
  party_binding: { type: 'party_binding' },
}

export function payloadKeysOf(def: StepTypeDef, params: StepAction): string[] {
  const schema = def.payloadSchema(params) as z.ZodObject
  return Object.keys(schema.shape)
}
