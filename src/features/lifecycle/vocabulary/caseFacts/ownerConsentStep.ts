import { z } from 'zod'
import { caseParcels } from '@/features/lifecycle/facts/vocabulary/ownerConsent'
import {
  civilDateField,
  dateField,
  refsOf,
  textField,
  uuidSchema,
} from '@/features/lifecycle/steps/fields'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import { STEP_PARAMS } from './keys'

export const OWNER_CONSENT: StepTypeDef = {
  paramsSchema: STEP_PARAMS.owner_consent,
  payloadSchema: () =>
    z.strictObject({
      consented_on: civilDateField,
      parcel_id: uuidSchema,
      owner_name: z.string().trim().min(1),
      consented: z.boolean().optional(),
      document_id: uuidSchema.optional(),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [
    dateField('consented_on', 'Date of the consent'),
    textField('parcel_id', 'Parcel', true),
    textField('owner_name', 'Owner of record', true),
    { key: 'consented', label: 'The owner consents', type: 'checkbox', required: false },
    textField('document_id', 'Consent document', false),
  ],
  dateKey: 'consented_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
  async problem(tx, ctx, payload) {
    const parcels = await caseParcels(tx, ctx.case, ctx.signal)
    return parcels.includes(String(payload.parcel_id)) ? null : 'consent_parcel_not_on_case'
  },
}
