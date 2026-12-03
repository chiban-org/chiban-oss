'use server'

import { z } from 'zod'
import { choice, civilDate, recordId } from '@/features/input/schemas'
import { COURT_RULINGS, recordCourtRuling } from '@/features/mapAmendments/courtRuling'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { optionalRecordId } from '../../boards/formFields'
import { mapAmendmentRefusal } from './mapAmendmentCopy'

const RULING_FORM = z.object({
  petitionId: recordId('the court petition'),
  ruledOn: civilDate('the date of the ruling'),
  outcome: choice('the ruling', COURT_RULINGS),
  documentId: optionalRecordId('the court order'),
})

export async function recordCourtRulingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RULING_FORM, async ({ db, actor, signal }, input) => {
    const { documentId, ...rest } = input
    const made = await recordCourtRuling(
      db,
      actor,
      { ...rest, ...(documentId === null ? {} : { documentId }) },
      signal,
    )
    if (made.ok) return { ok: true, message: "Court's ruling recorded. The petition is resolved." }
    if (made.error === 'future_date') {
      return refuseField('ruledOn', 'Enter a date that is today or earlier.')
    }
    if (made.error === 'before_petition') {
      return refuseField('ruledOn', mapAmendmentRefusal(made.error))
    }
    return { ok: false, error: mapAmendmentRefusal(made.error) }
  })
}
