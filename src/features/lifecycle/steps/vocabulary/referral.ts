import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { STEP_PARAMS } from '@/features/lifecycle/vocabulary/steps/keys'
import {
  civilDateField,
  dateField,
  noteSchema,
  outcomeField,
  refsOf,
  textField,
  uuidSchema,
} from '../fields'
import type { StepAction } from '../params'
import type { StepTypeDef } from '../types'
import { DOCUMENT_FIELD } from './offer'

function outcomesOf(params: StepAction): readonly string[] {
  return (params.outcomes as string[] | undefined) ?? []
}

function outcomeSchema(params: StepAction): z.ZodType<string> {
  const [first, ...rest] = outcomesOf(params)
  return first === undefined ? z.string().min(1) : z.enum([first, ...rest])
}

function conditionsField(params: StepAction): FormField[] {
  return params.conditions === true
    ? [{ key: 'conditions', label: 'Conditions', type: 'textarea', required: false }]
    : []
}

export const REFERRAL: StepTypeDef = {
  paramsSchema: STEP_PARAMS.referral,
  payloadSchema: () =>
    z.strictObject({
      sent_on: civilDateField,
      recipient_name: z.string().trim().min(1),
      document_id: uuidSchema.optional(),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [
    dateField('sent_on', 'Date referred'),
    textField('recipient_name', 'Referred to', true),
    DOCUMENT_FIELD,
  ],
  dateKey: 'sent_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}

export const REFERRAL_REPLY: StepTypeDef = {
  paramsSchema: STEP_PARAMS.referral_reply,
  payloadSchema: (params) =>
    z.strictObject({
      outcome: outcomeSchema(params),
      received_on: civilDateField,
      ...(params.conditions === true ? { conditions: noteSchema.optional() } : {}),
      document_id: uuidSchema.optional(),
    }),
  outcomes: outcomesOf,
  capability: 'application.manage',
  fields: (params) => [
    outcomeField(outcomesOf(params)),
    dateField('received_on', 'Date reply received'),
    ...conditionsField(params),
    DOCUMENT_FIELD,
  ],
  dateKey: 'received_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}
