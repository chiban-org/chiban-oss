import { z } from 'zod'
import { civilDateField, dateField, refsOf, uuidSchema } from './fields'
import type { StepTypeDef } from './types'

export const NOTICE_PARAMS = z.strictObject({ type: z.literal('notice') })

export const NOTICE_PAYLOAD_KEYS: readonly string[] = ['notice_set_id', 'given_on']

export const NOTICE: StepTypeDef = {
  paramsSchema: NOTICE_PARAMS,
  payloadSchema: () => z.strictObject({ notice_set_id: uuidSchema, given_on: civilDateField }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [dateField('given_on', 'Date notice given')],
  dateKey: 'given_on',
  refs: (payload) => refsOf(payload, 'noticeSetIds', 'notice_set_id'),
}
