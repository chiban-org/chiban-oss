import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { OFFER_OUTCOMES, STEP_PARAMS } from '@/features/lifecycle/vocabulary/steps/keys'
import {
  civilDateField,
  dateField,
  noteField,
  noteSchema,
  outcomeField,
  refsOf,
  textField,
  uuidSchema,
} from '../fields'
import type { StepAction } from '../params'
import type { StepTypeDef } from '../types'

interface OfferOption {
  key: string
  label: string
}

function optionsOf(params: StepAction): readonly OfferOption[] {
  return (params.options as OfferOption[] | undefined) ?? []
}

function optionKey(params: StepAction): z.ZodType<string> {
  const keys = optionsOf(params).map((o) => o.key)
  const [first, ...rest] = keys
  return first === undefined ? z.string().min(1) : z.enum([first, ...rest])
}

export const DOCUMENT_FIELD = textField('document_id', 'Document', false)

function choicesOf(params: StepAction) {
  return optionsOf(params).map((o) => ({ value: o.key, label: o.label }))
}

export const OFFER: StepTypeDef = {
  paramsSchema: STEP_PARAMS.offer,
  payloadSchema: (params) =>
    z.strictObject({
      offered_on: civilDateField,
      options: z
        .array(optionKey(params))
        .min(1)
        .refine((keys) => new Set(keys).size === keys.length),
      note: noteSchema.optional(),
      document_id: uuidSchema.optional(),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: (params): FormField[] => [
    dateField('offered_on', 'Date offered'),
    {
      key: 'options',
      label: 'Options offered',
      type: 'multiselect',
      required: true,
      options: choicesOf(params),
    },
    noteField(),
    DOCUMENT_FIELD,
  ],
  dateKey: 'offered_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}

export const OFFER_RESPONSE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.offer_response,
  payloadSchema: (params) =>
    z
      .strictObject({
        outcome: z.enum(OFFER_OUTCOMES),
        responded_on: civilDateField,
        accepted_option: optionKey(params).optional(),
        note: noteSchema.optional(),
        document_id: uuidSchema.optional(),
      })
      .refine((p) => (p.outcome === 'accepted') === (p.accepted_option !== undefined), {
        path: ['accepted_option'],
      }),
  outcomes: () => OFFER_OUTCOMES,
  capability: 'application.manage',
  fields: (params): FormField[] => [
    outcomeField(OFFER_OUTCOMES),
    dateField('responded_on', 'Date answered'),
    {
      key: 'accepted_option',
      label: 'Option accepted',
      type: 'select',
      required: false,
      options: choicesOf(params),
    },
    noteField(),
    DOCUMENT_FIELD,
  ],
  dateKey: 'responded_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}
