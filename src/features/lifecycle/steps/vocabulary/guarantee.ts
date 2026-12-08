import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { GUARANTEE_KINDS, STEP_PARAMS } from '@/features/lifecycle/vocabulary/steps/keys'
import type { CivilDate } from '@/types/civilDate'
import {
  choiceField,
  civilDateField,
  countField,
  dateField,
  refsOf,
  textField,
  uuidSchema,
} from '../fields'
import type { StepTypeDef } from '../types'

const EXPIRES: FormField = { ...dateField('expires_on', 'Date it expires'), required: false }

export const PERFORMANCE_GUARANTEE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.performance_guarantee,
  payloadSchema: () =>
    z.strictObject({
      posted_on: civilDateField,
      kind: z.enum(GUARANTEE_KINDS),
      amount_cents: z.number().int().positive(),
      surety: z.string().trim().min(1).optional(),
      expires_on: civilDateField.optional(),
      document_id: uuidSchema,
    }),
  outcomes: () => null,
  capability: 'payment.collect',
  fields: () => [
    dateField('posted_on', 'Date posted'),
    choiceField('kind', 'Kind of guarantee', GUARANTEE_KINDS),
    countField('amount_cents', 'Amount in cents'),
    textField('surety', 'Surety or bank', false),
    EXPIRES,
    textField('document_id', 'Document', true),
  ],
  dateKey: 'posted_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
  async afterWrite(tx, ctx, payload) {
    const { postGuarantee } = await import('@/features/lifecycle/vocabulary/steps/guarantees')
    await postGuarantee(tx, ctx, {
      kind: payload.kind as (typeof GUARANTEE_KINDS)[number],
      amountCents: payload.amount_cents as number,
      postedOn: payload.posted_on as CivilDate,
      expiresOn: (payload.expires_on as CivilDate | undefined) ?? null,
    })
  },
}
