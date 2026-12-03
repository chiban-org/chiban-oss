'use server'

import { revalidatePath } from 'next/cache'
import { type HearingResult, recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { getObjectStore } from '@/features/storage/objectStore'
import { formatCivilDate } from '@/lib/formatDate'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { runStaffFormToday } from '@/server/formInputToday'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import {
  citationHearingNoticeForm,
  RESIDENT_NOT_CONFIRMED,
  recordCitationHearingForm,
  residentRefusal,
  scheduleCitationHearingForm,
} from './citationForms'

const HEARING_COPY: Readonly<Record<string, string>> = {
  forbidden: errorCopy('forbidden'),
  not_found: errorCopy('not_found'),
  no_hearing_requested: 'No hearing was requested on this citation.',
  not_enforcement_board: 'Choose a meeting of the code enforcement board.',
  meeting_cancelled: 'That meeting was cancelled. Choose another meeting.',
  notice_window_passed:
    'That meeting is too soon to give the notice state law requires. Choose a later meeting.',
  not_scheduled: 'That hearing is no longer scheduled.',
  future_date: 'That date is after today.',
  already_recorded: 'That is already recorded.',
  meeting_not_reached: 'The hearing can be recorded once the meeting has started.',
  notice_stale:
    'The meeting time or place changed after the notice went out. Send a new notice, or move the hearing.',
  notice_missing: 'Record the hearing notice before recording that the person did not appear.',
  notice_late:
    'The hearing notice went out late, so the person cannot be held to have failed to appear. Move the hearing to a later meeting.',
  resident_not_confirmed: RESIDENT_NOT_CONFIRMED,
  findings_required: 'Enter the findings of the board.',
  nothing_ordered: 'An order that upholds the citation needs a fine, a remedy, or both.',
  fine_over_maximum:
    'The fine and any fine for a missed remedy together are more than the most the board may impose for this citation.',
  order_before_hearing: 'The order cannot be dated before the hearing.',
  remedy_due_before_order: 'The remedy cannot be due before the order.',
  not_awaiting_hearing:
    'This citation is no longer waiting for a hearing. It was paid, withdrawn or already decided.',
}

function settle(result: Result<unknown, string>, message: string): ActionResult {
  if (!result.ok) return { ok: false, error: HEARING_COPY[result.error] ?? errorCopy('invalid') }
  revalidatePath('/staff/enforcement')
  return { ok: true, message }
}

export async function scheduleCitationHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    scheduleCitationHearingForm,
    async ({ db, actor, signal }, input) => {
      const result = await scheduleCitationHearing(db, actor, input, signal)
      return settle(
        result,
        result.ok
          ? `Hearing scheduled. Send the notice by ${formatCivilDate(result.value.noticeDue)}.`
          : '',
      )
    },
  )
}

export async function citationHearingNoticeAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    citationHearingNoticeForm,
    async ({ db, actor, signal }, input) => {
      const refused = residentRefusal(input)
      if (refused !== null) return refused
      const result = await recordCitationHearingNotice(db, actor, input, signal)
      const late = result.ok && !result.value.timely ? ' It went out after the notice was due.' : ''
      return settle(result, `Hearing notice recorded.${late}`)
    },
  )
}

type HearingInput = {
  appeared: 'yes' | 'no'
  continuanceDeclined: boolean
  outcome: 'upheld' | 'dismissed' | null
  findings: string | null
  orderIssuedOn: CivilDate | null
  fine: number | null
  remedyText: string | null
  remedyDueOn: CivilDate | null
  fineIfNotRemedied: number | null
}

function hearingResultOf(input: HearingInput): HearingResult | ActionResult {
  if (input.appeared === 'no') return { appeared: false }
  if (input.outcome === null) return refuseField('outcome', 'Choose the outcome.')
  if (input.findings === null) return refuseField('findings', 'Enter the findings of the board.')
  if (input.orderIssuedOn === null)
    return refuseField('orderIssuedOn', 'Enter the date of the order.')
  const heard = {
    appeared: true as const,
    findings: input.findings,
    orderIssuedOn: input.orderIssuedOn,
    continuanceDeclined: input.continuanceDeclined,
  }
  if (input.outcome === 'dismissed') return { ...heard, outcome: 'dismissed' }
  if ((input.remedyText === null) !== (input.remedyDueOn === null)) {
    return refuseField('remedyDueOn', 'Enter both the remedy and its due date, or neither.')
  }
  return {
    ...heard,
    outcome: 'upheld',
    fineCents: input.fine,
    remedy:
      input.remedyText === null || input.remedyDueOn === null
        ? null
        : {
            text: input.remedyText,
            dueOn: input.remedyDueOn,
            fineIfNotRemediedCents: input.fineIfNotRemedied,
          },
  }
}

export async function recordCitationHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(
    formData,
    recordCitationHearingForm,
    async ({ db, actor, signal }, input) => {
      const result = hearingResultOf(input)
      if ('ok' in result) return result
      return settle(
        await recordCitationHearing(
          db,
          getObjectStore(),
          actor,
          { hearingId: input.hearingId, result },
          signal,
        ),
        'Hearing recorded and the final order entered.',
      )
    },
  )
}
