'use server'

import { z } from 'zod'
import { packDeterminations } from '@/features/determinations/declared'
import { recordDetermination } from '@/features/determinations/record'
import { trimmed } from '@/features/input/field'
import { inputField, optionalText, recordId } from '@/features/input/schemas'
import { DETERMINATION_KEY_MAX_LENGTH } from '@/features/packs/schema/determinations'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { err, ok } from '@/types/result'
import { errorOrField } from './formFields'

const chosen = () =>
  inputField((raw) => {
    const value = trimmed(raw)
    return value === '' || value.length > DETERMINATION_KEY_MAX_LENGTH
      ? err('Choose a determination.')
      : ok(value)
  })

const DETERMINATION_FORM = z.object({
  applicationId: recordId('an application'),
  determinationKey: chosen(),
  determination: chosen(),
  reason: optionalText('a reason', { max: 1000 }),
  supplierKey: optionalText('a water supplier', { max: 100 }),
  reference: optionalText('a reference', { max: 200 }),
})

export async function recordDeterminationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, DETERMINATION_FORM, async ({ db, actor, signal }, input) => {
    const recorded = await recordDetermination(
      db,
      actor,
      {
        applicationId: input.applicationId,
        key: input.determinationKey,
        answer: input.determination,
        reason: input.reason ?? '',
        supplierKey: input.supplierKey,
        reference: input.reference,
      },
      signal,
    )
    if (!recorded.ok && recorded.error === 'reference_required') {
      return refuseField('reference', 'Enter the reference for this answer.')
    }
    const message =
      packDeterminations().find((d) => d.key === input.determinationKey)?.recordedMessage ??
      'Determination recorded.'
    return errorOrField(recorded, message, {
      reason_required: 'reason',
      supplier_required: 'supplierKey',
      unknown_supplier: 'supplierKey',
      unknown_answer: 'determination',
    })
  })
}
