import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { civilDateField, dateField, refsOf, uuidSchema } from './fields'
import type { StepAction } from './params'
import type { StepTypeDef } from './types'
import { NOTICE_VOCABULARY_PARAMS } from './vocabulary/noticeParams'

export const NOTICE_PARAMS = z.strictObject({
  type: z.literal('notice'),
  ...NOTICE_VOCABULARY_PARAMS,
})

export const NOTICE_PAYLOAD_KEYS: readonly string[] = ['notice_set_id', 'given_on']

function publishes(params: StepAction): boolean {
  return params.publications !== undefined
}

function withoutNoticeSet(params: StepAction): boolean {
  return publishes(params) || params.postIssuance !== undefined
}

const PUBLISHED: FormField = {
  key: 'published_on',
  label: 'Dates published, one per line (YYYY-MM-DD)',
  type: 'textarea',
  required: true,
}

export const NOTICE: StepTypeDef = {
  paramsSchema: NOTICE_PARAMS,
  payloadSchema: (params) =>
    z.strictObject({
      notice_set_id: withoutNoticeSet(params) ? uuidSchema.optional() : uuidSchema,
      given_on: civilDateField,
      ...(publishes(params) ? { published_on: z.string().trim().min(1) } : {}),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: (params) => [
    dateField('given_on', 'Date notice given'),
    ...(publishes(params) ? [PUBLISHED] : []),
  ],
  dateKey: 'given_on',
  refs: (payload) => refsOf(payload, 'noticeSetIds', 'notice_set_id'),
}
