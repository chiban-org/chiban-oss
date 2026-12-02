'use server'

import { getMailTransport } from '@/features/mail/transport'
import { recordClarificationAnswer } from '@/features/rtk/clarification'
import { denyRequest } from '@/features/rtk/denial'
import type { ReleaseDelivery } from '@/features/rtk/releaseDelivery'
import { type ReissueError, reissueReleaseLink } from '@/features/rtk/releaseReissue'
import { createRelease } from '@/features/rtk/releases'
import { closeRequest, logRequest } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import { recordWithholding } from '@/features/rtk/withholdings'
import { getObjectStore } from '@/features/storage/objectStore'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { runStaffFormToday } from '@/server/formInputToday'
import { recordsOutcome } from '@/server/recordsAction'
import { sendLetterOutcome } from './letterSent'
import {
  clarificationAnswerForm,
  closeRequestForm,
  denyRequestForm,
  firstResponseForm,
  logRequestForm,
  reissueLinkForm,
  releaseForm,
  withholdingForm,
} from './requestForms'

export async function logRequestAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(formData, logRequestForm, async ({ db, actor, signal }, input) => {
    const logged = await logRequest(
      db,
      actor,
      {
        receivedOn: input.receivedOn,
        receivedVia: input.receivedVia,
        description: input.description,
        ...(input.requesterName === null ? {} : { requesterName: input.requesterName }),
        ...(input.requesterContact === null ? {} : { requesterContact: input.requesterContact }),
        ...(input.residencyCategory === null ? {} : { residencyCategory: input.residencyCategory }),
      },
      signal,
    )
    const message = logged.ok ? `Request ${logged.value.number} logged.` : ''
    return recordsOutcome(logged, message, {
      future_date: 'receivedOn',
      unknown_residency: 'residencyCategory',
    })
  })
}

export async function firstResponseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    firstResponseForm,
    async ({ db, actor, signal }, input) =>
      await sendLetterOutcome(
        { db, actor, signal },
        {
          requestId: input.requestId,
          result: await recordFirstResponse(
            db,
            getObjectStore(),
            actor,
            {
              requestId: input.requestId,
              kind: input.kind,
              respondedOn: input.respondedOn,
              ...(input.websiteUrl === null ? {} : { websiteUrl: input.websiteUrl }),
              ...(input.clarification === null ? {} : { clarification: input.clarification }),
              ...(input.denialReason === null ? {} : { denialReason: input.denialReason }),
              ...(input.statedDate === null || input.delayReason === null
                ? {}
                : {
                    timeStatement: {
                      statedDate: input.statedDate,
                      delayReason: input.delayReason,
                      ...(input.inspectionPlace === null
                        ? {}
                        : { inspectionPlace: input.inspectionPlace }),
                      ...(input.inspectionTime === null
                        ? {}
                        : { inspectionTime: input.inspectionTime }),
                      costEstimate:
                        input.costLabel === null || input.costDollars === null
                          ? []
                          : [{ label: input.costLabel, cents: input.costDollars }],
                    },
                  }),
            },
            signal,
          ),
        },
        {
          lead: 'Response recorded',
          fieldOf: {
            future_date: 'respondedOn',
            before_received: 'respondedOn',
            before_acknowledged: 'respondedOn',
            website_url_required: 'websiteUrl',
            stated_date_required: 'statedDate',
            inspection_details_required: 'inspectionPlace',
          },
        },
      ),
  )
}

export async function denyRequestAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    denyRequestForm,
    async ({ db, actor, signal }, input) =>
      await sendLetterOutcome(
        { db, actor, signal },
        {
          requestId: input.requestId,
          result: await denyRequest(
            { db, store: getObjectStore(), actor, signal },
            {
              requestId: input.requestId,
              deniedOn: input.deniedOn,
              ...(input.denialReason === null ? {} : { denialReason: input.denialReason }),
            },
          ),
        },
        {
          lead: 'Denial recorded',
          fieldOf: { future_date: 'deniedOn', before_statement: 'deniedOn' },
        },
      ),
  )
}

export async function withholdingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, withholdingForm(), async ({ db, actor, signal }, input) =>
    recordsOutcome(
      await recordWithholding(
        db,
        actor,
        {
          requestId: input.requestId,
          scope: input.scope,
          recordDescription: input.recordDescription,
          exemptionKey: input.exemptionKey,
          explanation: input.explanation,
          ...(input.otherCitation === null ? {} : { otherCitation: input.otherCitation }),
        },
        signal,
      ),
      'Withholding recorded.',
      {
        unknown_exemption: 'exemptionKey',
        citation_required: 'otherCitation',
        explanation_required: 'explanation',
      },
    ),
  )
}

const RELEASED_COPY: Record<Exclude<ReleaseDelivery, 'none'>, string> = {
  attached: 'Records released and emailed to the requester.',
  link: 'Records released and a link emailed to the requester.',
  link_fallback:
    'Records released. The files were too large to attach, so the requester was emailed a link instead.',
}

export async function createReleaseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(formData, releaseForm, async ({ db, actor, signal }, input) => {
    const released = await createRelease(
      db,
      getObjectStore(),
      getMailTransport(),
      actor,
      {
        requestId: input.requestId,
        releasedOn: input.releasedOn,
        method: input.method,
        items: input.items,
        ...(input.recipientEmail === null ? {} : { recipientEmail: input.recipientEmail }),
      },
      signal,
    )
    const fieldOf = {
      future_date: 'releasedOn',
      before_received: 'releasedOn',
      before_acknowledged: 'releasedOn',
      recipient_required: 'recipientEmail',
      approval_missing: 'items',
      approval_revoked: 'items',
      duplicate_document: 'items',
    }
    if (released.ok && released.value.delivery !== 'none')
      return { ok: true, message: RELEASED_COPY[released.value.delivery] }
    return await sendLetterOutcome(
      { db, actor, signal },
      { requestId: input.requestId, result: released },
      { lead: 'Records released', fieldOf },
    )
  })
}

const REISSUE_COPY: Partial<Record<ReissueError, string>> = {
  no_link: 'This release was not sent as a link.',
  link_revoked: 'This link was turned off, so it cannot be sent again.',
  link_active: 'The current link still works. Send a new one after it expires.',
  send_failed: 'The email could not be sent. No new link was made.',
}

export async function reissueLinkAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, reissueLinkForm, async ({ db, actor, signal }, input) => {
    const result = await reissueReleaseLink({ db, mail: getMailTransport(), signal }, actor, input)
    if (result.ok) return { ok: true, message: 'A new link was emailed.' }
    const copy = REISSUE_COPY[result.error]
    return copy === undefined ? recordsOutcome(result, '') : { ok: false, error: copy }
  })
}

export async function closeRequestAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, closeRequestForm, async ({ db, actor, signal }, input) =>
    recordsOutcome(
      await closeRequest(
        db,
        actor,
        {
          requestId: input.requestId,
          to: input.to,
          expectedRowVersion: input.expectedRowVersion,
          ...(input.withdrawalNote === null ? {} : { withdrawalNote: input.withdrawalNote }),
        },
        signal,
      ),
      'Request updated.',
    ),
  )
}

export async function clarificationAnswerAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    clarificationAnswerForm,
    async ({ db, actor, signal }, input) =>
      recordsOutcome(
        await recordClarificationAnswer(
          db,
          actor,
          {
            requestId: input.requestId,
            answer: input.answer,
            answeredOn: input.answeredOn,
            expectedRowVersion: input.expectedRowVersion,
          },
          signal,
        ),
        'Answer recorded.',
        { before_acknowledgement: 'answeredOn', future_date: 'answeredOn' },
      ),
  )
}
