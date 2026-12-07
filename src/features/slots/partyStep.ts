import { z } from 'zod'
import type { Tx } from '@/db/client'
import {
  civilDateField,
  dateField,
  NO_REFS,
  noteField,
  noteSchema,
  textField,
} from '@/features/lifecycle/steps/fields'
import { STEP_PARAMS } from '@/features/lifecycle/steps/params'
import type { StepCtx, StepTypeDef } from '@/features/lifecycle/steps/types'

const optionalText = z.string().trim().min(1).optional()

export const PARTY_CONSENTS = ['applicant', 'town'] as const

export function consentsOf(raw: unknown): string[] {
  return typeof raw === 'string'
    ? raw
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c !== '')
    : []
}

function byAgreement(ctx: StepCtx): boolean {
  return (ctx.transition.effects ?? []).some(
    (e) => e.type === 'bind_slot' && (e as { source?: unknown }).source === 'agreement',
  )
}

export const PARTY_BINDING: StepTypeDef = {
  paramsSchema: STEP_PARAMS.party_binding,
  payloadSchema: () =>
    z.strictObject({
      bound_on: civilDateField,
      party_name: z.string().trim().min(1),
      party_license: optionalText,
      licensed_through: civilDateField.optional(),
      party_email: z.email().optional(),
      consents: optionalText,
      note: noteSchema.optional(),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [
    dateField('bound_on', 'Date bound'),
    textField('party_name', 'Name', true),
    textField('party_license', 'License number', false),
    { key: 'licensed_through', label: 'Licensed through', type: 'date', required: false },
    textField('party_email', 'Email', false),
    textField('consents', 'Consents given (applicant, town)', false),
    noteField(),
  ],
  dateKey: 'bound_on',
  refs: () => NO_REFS,
  problem(_tx: Tx, ctx: StepCtx, payload: Record<string, unknown>): Promise<string | null> {
    if (!byAgreement(ctx)) return Promise.resolve(null)
    const given = consentsOf(payload.consents)
    const complete = PARTY_CONSENTS.every((c) => given.includes(c))
    return Promise.resolve(complete ? null : 'field_required:consents')
  },
}
