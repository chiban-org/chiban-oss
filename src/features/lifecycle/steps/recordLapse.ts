import { z } from 'zod'
import { civilDateField, dateField, NO_REFS, noteField, noteSchema } from './fields'
import { STEP_PARAMS } from './params'
import type { StepTypeDef } from './types'

export const RECORD_LAPSE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.record_lapse,
  payloadSchema: () => z.strictObject({ lapsed_on: civilDateField, note: noteSchema.optional() }),
  outcomes: () => null,
  capability: 'board.record',
  fields: () => [dateField('lapsed_on', 'Date the deadline passed'), noteField()],
  dateKey: 'lapsed_on',
  refs: () => NO_REFS,
}
