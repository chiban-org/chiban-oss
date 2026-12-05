import type { z } from 'zod'
import type { StepAction, StepTypeKey } from './params'
import type { StepTypeDef } from './types'

export const FULL_PARAMS: Record<StepTypeKey, StepAction> = {
  staff_action: { type: 'staff_action', outcomes: ['grant'] },
  completeness: { type: 'completeness' },
  body_vote: { type: 'body_vote', outcomes: ['grant', 'deny'], findings: true, conditions: true },
  hearing: { type: 'hearing' },
  notice: { type: 'notice' },
  transmittal: { type: 'transmittal' },
  service: { type: 'service', methods: ['hand', 'mail'] },
  payment: { type: 'payment' },
  court_ruling: { type: 'court_ruling', outcomes: ['upheld', 'reversed'] },
  review_request: { type: 'review_request' },
  inspection_result: { type: 'inspection_result', outcomes: ['passed', 'failed'] },
}

export function payloadKeysOf(def: StepTypeDef, params: StepAction): string[] {
  const schema = def.payloadSchema(params) as z.ZodObject
  return Object.keys(schema.shape)
}
