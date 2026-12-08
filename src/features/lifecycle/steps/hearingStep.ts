import { z } from 'zod'
import { civilDateField, dateField, refsOf, uuidSchema } from './fields'
import type { StepTypeDef } from './types'

export const HEARING_PARAMS = z.strictObject({ type: z.literal('hearing') })

export const HEARING_PAYLOAD_KEYS: readonly string[] = ['hearing_id', 'held_on']

export const HEARING: StepTypeDef = {
  paramsSchema: HEARING_PARAMS,
  payloadSchema: () => z.strictObject({ hearing_id: uuidSchema, held_on: civilDateField }),
  outcomes: () => null,
  capability: 'board.record',
  fields: () => [dateField('held_on', 'Date held')],
  dateKey: 'held_on',
  refs: (payload) => refsOf(payload, 'hearingIds', 'hearing_id'),
}
