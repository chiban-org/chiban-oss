import { z } from 'zod'
import {
  choiceField,
  civilDateField,
  countField,
  dateField,
  NO_REFS,
  textField,
  uuidSchema,
} from './fields'
import { STEP_PARAMS } from './params'
import type { StepRefs, StepTypeDef } from './types'

const none = () => null

function refsOf(payload: Record<string, unknown>, key: keyof StepRefs, field: string): StepRefs {
  const id = payload[field]
  return { ...NO_REFS, [key]: typeof id === 'string' ? [id] : [] }
}

export const HEARING: StepTypeDef = {
  paramsSchema: STEP_PARAMS.hearing,
  payloadSchema: () => z.strictObject({ hearing_id: uuidSchema, held_on: civilDateField }),
  outcomes: none,
  capability: 'board.record',
  fields: () => [dateField('held_on', 'Date held')],
  dateKey: 'held_on',
  refs: (payload) => refsOf(payload, 'hearingIds', 'hearing_id'),
}

export const NOTICE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.notice,
  payloadSchema: () => z.strictObject({ notice_set_id: uuidSchema, given_on: civilDateField }),
  outcomes: none,
  capability: 'application.manage',
  fields: () => [dateField('given_on', 'Date notice given')],
  dateKey: 'given_on',
  refs: (payload) => refsOf(payload, 'noticeSetIds', 'notice_set_id'),
}

export const TRANSMITTAL: StepTypeDef = {
  paramsSchema: STEP_PARAMS.transmittal,
  payloadSchema: () =>
    z.strictObject({
      sent_on: civilDateField,
      recipient: z.string().trim().min(1),
      document_id: uuidSchema.optional(),
    }),
  outcomes: none,
  capability: 'board.record',
  fields: () => [dateField('sent_on', 'Date sent'), textField('recipient', 'Recipient', true)],
  dateKey: 'sent_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}

export const LETTER: StepTypeDef = {
  paramsSchema: STEP_PARAMS.letter,
  payloadSchema: () =>
    z.strictObject({ sent_on: civilDateField, document_id: uuidSchema.optional() }),
  outcomes: none,
  capability: 'application.manage',
  fields: () => [dateField('sent_on', 'Date sent')],
  dateKey: 'sent_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
}

export const SERVICE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.service,
  payloadSchema(params) {
    const methods = (params.methods as string[] | undefined) ?? []
    return z.strictObject({
      served_on: civilDateField,
      method: z.enum(methods as [string, ...string[]]),
      served_party: z.string().trim().min(1),
    })
  },
  outcomes: none,
  capability: 'enforcement.record_service',
  fields: (params) => [
    dateField('served_on', 'Date served'),
    choiceField('method', 'Method', (params.methods as string[] | undefined) ?? []),
    textField('served_party', 'Party served', true),
  ],
  dateKey: 'served_on',
  refs: () => NO_REFS,
}

export const PAYMENT: StepTypeDef = {
  paramsSchema: STEP_PARAMS.payment,
  payloadSchema: () =>
    z.strictObject({
      paid_on: civilDateField,
      amount_cents: z.number().int().min(0),
      reference: z.string().trim().min(1).optional(),
    }),
  outcomes: none,
  capability: 'payment.collect',
  fields: () => [
    dateField('paid_on', 'Date paid'),
    countField('amount_cents', 'Amount in cents'),
    textField('reference', 'Reference', false),
  ],
  dateKey: 'paid_on',
  refs: () => NO_REFS,
}
