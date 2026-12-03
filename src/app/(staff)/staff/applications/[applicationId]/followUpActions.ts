'use server'

import { z } from 'zod'
import { FOLLOW_UP_KINDS } from '@/db/schema'
import { recordRestrictionAmendment } from '@/features/followUps/amendment'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { recordCertificateRelease } from '@/features/followUps/release'
import {
  type RestrictionRefundError,
  refundRestrictionFees,
} from '@/features/followUps/restrictionRefund'
import {
  choice,
  civilDate,
  optionalCivilDate,
  optionalText,
  recordId,
  requiredText,
} from '@/features/input/schemas'
import { formatCents } from '@/lib/money'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'
import { releaseInput } from './followUpReleaseInput'

const FILING_FORM = z.object({
  applicationId: applicationIdField(),
  kind: choice('the follow-up', FOLLOW_UP_KINDS),
  filedOn: civilDate('the date filed'),
  reference: requiredText('the book and page or instrument number', { max: 200 }),
  documentId: recordId('the recorded document'),
  releaseFiledOn: optionalCivilDate('the date the release was filed'),
  releaseReference: optionalText('the release reference', { max: 200 }),
})

const RELEASE_FORM = z.object({
  applicationId: applicationIdField(),
  releasedOn: civilDate('the date the release was filed'),
  reference: requiredText('the release reference', { max: 200 }),
  documentId: recordId('the recorded release'),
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

const RELEASE_FIELD_COPY: Readonly<Record<string, string>> = {
  releaseFiledOn: 'Enter the date the release was filed.',
  releaseReference: 'Enter the book and page or instrument number of the release.',
}

const RELEASE_DATE_COPY: Readonly<Record<string, string>> = {
  release_future_date: FUTURE,
  release_before_certificate:
    'Enter a release date on or after the date the earlier certificate was filed.',
  release_before_amendment: 'Enter a release date on or after the amendment.',
}

export async function recordFollowUpFilingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, FILING_FORM, async ({ db, actor, signal }, input) => {
    const release = releaseInput(input)
    if (!release.ok) return refuseField(release.error, RELEASE_FIELD_COPY[release.error] ?? '')
    const result = await recordFollowUpFiling(
      db,
      actor,
      {
        applicationId: input.applicationId,
        kind: input.kind,
        filedOn: input.filedOn,
        reference: input.reference,
        documentId: input.documentId,
        ...release.value,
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
    const releaseDate = RELEASE_DATE_COPY[result.error]
    if (releaseDate !== undefined) return refuseField('releaseFiledOn', releaseDate)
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

const RELEASE_REFUSALS: Readonly<Record<string, string>> = {
  not_found: FILING_REFUSALS.not_found ?? '',
  document_not_found: FILING_REFUSALS.document_not_found ?? '',
  wrong_document: FILING_REFUSALS.wrong_document ?? '',
  nothing_to_release: 'No filed certificate is waiting to be released.',
  certificate_open:
    'A replacement certificate is waiting to be filed. Record the release with that filing.',
}

export async function recordCertificateReleaseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RELEASE_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordCertificateRelease(db, actor, input, signal)
    if (result.ok) return { ok: true, message: 'Release recorded.' }
    const dated = RELEASE_DATE_COPY[result.error]
    if (dated !== undefined) return refuseField('releasedOn', dated)
    if (result.error === 'reference_required') {
      return refuseField('reference', 'Enter the book and page or instrument number.')
    }
    return { ok: false, error: RELEASE_REFUSALS[result.error] ?? errorCopy(result.error) }
  })
}

const REFUND_FORM = z.object({ applicationId: applicationIdField() })

function refundFailure(error: RestrictionRefundError): string {
  if (typeof error !== 'string') return `The card processor reported a problem: ${error.detail}`
  if (error === 'no_refund_due') {
    return "No clerk's fee is waiting to be refunded on this application."
  }
  return errorCopy(error)
}

export async function refundRestrictionFeesAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, REFUND_FORM, async ({ db, actor, signal }, input) => {
    const result = await refundRestrictionFees(db, actor, input, signal)
    if (!result.ok) {
      return {
        ok: false,
        error: refundFailure(result.error),
      }
    }
    const amount = formatCents(result.value.refundedCents)
    return {
      ok: true,
      message: result.value.pending
        ? `Refund of ${amount} sent. The processor has not completed it yet.`
        : `Refunded ${amount} of the clerk's fee.`,
    }
  })
}
