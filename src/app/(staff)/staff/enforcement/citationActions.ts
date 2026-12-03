'use server'

import { revalidatePath } from 'next/cache'
import {
  recordCitationAppeal,
  recordFinalOrderNotice,
  recordRemedyResult,
} from '@/features/citations/finalOrders'
import { type CitationService, issueCitation } from '@/features/citations/issue'
import { recordCitationResponse, withdrawCitation } from '@/features/citations/responses'
import { getObjectStore } from '@/features/storage/objectStore'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { runStaffFormToday } from '@/server/formInputToday'
import type { Result } from '@/types/result'
import {
  citationAppealForm,
  citationResponseForm,
  finalOrderNoticeForm,
  issueCitationForm,
  RESIDENT_NOT_CONFIRMED,
  remedyResultForm,
  residentRefusal,
  withdrawCitationForm,
} from './citationForms'

const CITATION_COPY: Readonly<Record<string, string>> = {
  forbidden: errorCopy('forbidden'),
  not_found: errorCopy('not_found'),
  case_closed: 'This case is resolved or closed, so no citation can be issued.',
  no_citation_rule: 'State law here gives the town no code enforcement citations.',
  finding_not_open: 'That finding was already withdrawn or marked corrected.',
  not_offered:
    'That fine is not offered for this finding on the issue date. Check the fine schedule and the local options.',
  not_designated:
    'You are not on record as a designated enforcement officer on the issue date. An administrator can add it under Settings, Administration, Enforcement officers.',
  future_date: 'That date is after today.',
  offense_after_issue: 'The offense cannot be after the citation was issued.',
  method_not_allowed: 'State law does not allow that way of serving a citation.',
  service_facts_missing: 'Describe how the citation was served.',
  delivery_before_issue:
    'The copy for the town cannot be delivered before the citation was issued.',
  citation_open: 'That finding already has an open citation.',
  resident_not_confirmed: RESIDENT_NOT_CONFIRMED,
  cure_period_open:
    'A notice gave the person until a later date to correct this violation. Cite it only after that date passes.',
  not_open: 'That citation is no longer waiting for a response.',
  before_issue: 'The response cannot be dated before the citation was issued.',
  late: 'The response came after the last day to respond, so the citation became a final order.',
  default_fine_paid:
    'A payment is already recorded against the fine from the default order. Sort out the payment by hand first.',
  reason_required: 'Enter the reason.',
  final_order: 'The citation is already a final order, so it can no longer be withdrawn.',
  superseded: 'That final order was replaced by a timely response.',
  already_noticed: 'The notice of this final order is already recorded.',
  before_entry: 'The notice cannot be dated before the final order was entered.',
  no_remedy: 'That order set no remedy.',
  already_recorded: 'That is already recorded.',
  before_due: 'The remedy date has not passed yet.',
  appeal_waived: 'The appeal was waived on this final order.',
  before_order: 'The appeal cannot be dated before the final order.',
}

const CASE_PAGE = '/staff/enforcement'

function settle(
  result: Result<unknown, string>,
  message: string,
  caseId: string | null = null,
): ActionResult {
  if (!result.ok) return { ok: false, error: CITATION_COPY[result.error] ?? errorCopy('invalid') }
  revalidatePath(caseId === null ? CASE_PAGE : `${CASE_PAGE}/${caseId}`)
  return { ok: true, message }
}

function serviceOf(input: {
  serviceMethod: CitationService['method']
  violatorAbsent: boolean
  postingAttempts: string | null
}): CitationService | ActionResult {
  switch (input.serviceMethod) {
    case 'adult_on_premises':
      return input.violatorAbsent
        ? { method: 'adult_on_premises', violatorAbsent: true }
        : refuseField('violatorAbsent', 'Confirm the violator was not on the premises.')
    case 'posting':
      return input.postingAttempts === null
        ? refuseField('postingAttempts', 'Describe the earlier attempts to serve the citation.')
        : { method: 'posting', attempts: input.postingAttempts }
    case 'personal':
    case 'first_class_mail':
      return { method: input.serviceMethod }
  }
}

export async function issueCitationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    issueCitationForm,
    async ({ db, actor, signal }, input) => {
      const service = serviceOf(input)
      if ('ok' in service) return service
      const issued = await issueCitation(
        db,
        getObjectStore(),
        actor,
        {
          caseId: input.caseId,
          findingId: input.findingId,
          fineEntryId: input.fineEntryId,
          issuedOn: input.issuedOn,
          issuedAtMinute: input.issuedAt,
          violatorName: input.violatorName,
          violatorAddress: input.violatorAddress,
          offenseOn: input.offenseOn,
          offenseAtMinute: input.offenseAt,
          facts: input.facts,
          service,
          deliveredToOfficial: { name: input.deliveredToName, on: input.deliveredOn },
        },
        signal,
      )
      return settle(
        issued,
        issued.ok ? `Citation ${issued.value.number} issued.` : '',
        input.caseId,
      )
    },
  )
}

export async function citationResponseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    citationResponseForm,
    async ({ db, actor, signal }, input) =>
      settle(
        await recordCitationResponse(db, actor, input, signal),
        input.kind === 'paid'
          ? 'Recorded as paid. Now record the payment against the citation fine.'
          : 'Hearing request recorded.',
      ),
  )
}

export async function withdrawCitationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, withdrawCitationForm, async ({ db, actor, signal }, input) =>
    settle(await withdrawCitation(db, actor, input, signal), 'Citation withdrawn.'),
  )
}

export async function finalOrderNoticeAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    finalOrderNoticeForm,
    async ({ db, actor, signal }, input) =>
      residentRefusal(input) ??
      settle(
        await recordFinalOrderNotice(db, getObjectStore(), actor, input, signal),
        'Notice of the final order recorded.',
      ),
  )
}

export async function remedyResultAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(formData, remedyResultForm, async ({ db, actor, signal }, input) =>
    settle(
      await recordRemedyResult(
        db,
        actor,
        { finalOrderId: input.finalOrderId, remedied: input.remedied === 'yes', on: input.on },
        signal,
      ),
      'Remedy result recorded.',
    ),
  )
}

export async function citationAppealAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    citationAppealForm,
    async ({ db, actor, signal }, input) => {
      const result = await recordCitationAppeal(db, actor, input, signal)
      const late =
        result.ok && result.value.untimely ? ' It was filed after the appeal window.' : ''
      return settle(result, `Appeal recorded.${late}`)
    },
  )
}
