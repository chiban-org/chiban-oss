'use server'

import { z } from 'zod'
import { FOLLOW_UP_KINDS } from '@/db/schema'
import { recordRestrictionAmendment } from '@/features/followUps/amendment'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import {
  choice,
  civilDate,
  optionalCivilDate,
  optionalText,
  recordId,
  requiredText,
} from '@/features/input/schemas'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'

const FILING_FORM = z.object({
  applicationId: applicationIdField(),
  kind: choice('the follow-up', FOLLOW_UP_KINDS),
  filedOn: civilDate('the date filed'),
  reference: requiredText('the book and page or instrument number', { max: 200 }),
  documentId: recordId('the recorded document'),
  releaseFiledOn: optionalCivilDate('the date the release was filed'),
  releaseReference: optionalText('the release reference', { max: 200 }),
})

const AMENDMENT_FORM = z.object({
  applicationId: applicationIdField(),
  amendedOn: civilDate('the date of the amendment'),
  description: requiredText('what changed', { max: 2000 }),
})

const FUTURE = 'Enter a date that is today or earlier.'

const FILING_REFUSALS: Readonly<Record<string, string>> = {
  not_found: 'This application is no longer on the list. Reload the page.',
  no_open_follow_up: 'Nothing of this kind is waiting to be filed for this application.',
  document_not_found: 'Choose a document filed on this application.',
  wrong_document:
    'Choose the recorded document itself. A printed letter or a notice proof cannot stand for it.',
  release_required:
    'This certificate replaces an earlier one. Enter the date and reference of the release of the earlier certificate.',
  release_not_expected: 'No earlier certificate is waiting to be released.',
}

const AMENDMENT_REFUSALS: Readonly<Record<string, string>> = {
  not_found: 'This application is no longer on the list. Reload the page.',
  no_certificate_filed: 'Record the filed certificate before an amendment.',
  certificate_open: 'A certificate is already waiting to be filed for this restriction.',
  description_required: 'Describe what changed in the restriction.',
}

function releaseOf(input: z.output<typeof FILING_FORM>) {
  if (input.releaseFiledOn === null && input.releaseReference === null) return {}
  return {
    release: {
      filedOn: input.releaseFiledOn ?? input.filedOn,
      reference: input.releaseReference ?? '',
    },
  }
}

export async function recordFollowUpFilingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, FILING_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordFollowUpFiling(
      db,
      actor,
      {
        applicationId: input.applicationId,
        kind: input.kind,
        filedOn: input.filedOn,
        reference: input.reference,
        documentId: input.documentId,
        ...releaseOf(input),
      },
      signal,
    )
    if (result.ok) {
      return {
        ok: true,
        message: result.value.late ? 'Filing recorded. It was filed late.' : 'Filing recorded.',
      }
    }
    if (result.error === 'future_date') return refuseField('filedOn', FUTURE)
    if (result.error === 'before_final_action') {
      return refuseField('filedOn', 'Enter a date on or after the final action.')
    }
    if (result.error === 'reference_required') {
      return refuseField('reference', 'Enter the book and page or instrument number.')
    }
    return { ok: false, error: FILING_REFUSALS[result.error] ?? errorCopy(result.error) }
  })
}

export async function recordRestrictionAmendmentAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, AMENDMENT_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordRestrictionAmendment(db, actor, input, signal)
    if (result.ok) {
      return { ok: true, message: 'Amendment recorded. A new certificate is now due.' }
    }
    if (result.error === 'future_date') return refuseField('amendedOn', FUTURE)
    return { ok: false, error: AMENDMENT_REFUSALS[result.error] ?? errorCopy(result.error) }
  })
}
