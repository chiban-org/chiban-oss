'use server'

import { z } from 'zod'
import { REVIEW_REQUESTERS } from '@/db/schema'
import { choice, civilDate, requiredText } from '@/features/input/schemas'
import { recordReviewRequest } from '@/features/mapAmendments/reviewRequest'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { optionalRecordId } from '../../boards/formFields'
import { applicationIdField } from './actionInput'
import { mapAmendmentRefusal } from './mapAmendmentCopy'

const REQUEST_FORM = z.object({
  applicationId: applicationIdField(),
  filedOn: civilDate('the date the request was filed'),
  requestedBy: choice('who asked for review', REVIEW_REQUESTERS),
  requesterName: requiredText('the name of the person who asked', { max: 300 }),
  documentId: optionalRecordId('the request document'),
})

export async function recordReviewRequestAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, REQUEST_FORM, async ({ db, actor, signal }, input) => {
    const { documentId, ...rest } = input
    const made = await recordReviewRequest(
      db,
      actor,
      { ...rest, ...(documentId === null ? {} : { documentId }) },
      signal,
    )
    if (made.ok)
      return {
        ok: true,
        message: 'Review request recorded. The case is with the legislative body.',
      }
    if (made.error === 'future_date')
      return refuseField('filedOn', 'Enter a date that is today or earlier.')
    if (made.error === 'request_late' || made.error === 'before_recommendation') {
      return refuseField('filedOn', mapAmendmentRefusal(made.error))
    }
    return { ok: false, error: mapAmendmentRefusal(made.error) }
  })
}
