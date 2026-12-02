'use server'

import { z } from 'zod'
import { civilDate, recordId } from '@/features/input/schemas'
import {
  markLegislativeHearingHeld,
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'
import { mapAmendmentRefusal } from './mapAmendmentCopy'

const FUTURE_COPY = 'Enter a date that is today or earlier.'

function settled(
  result: { ok: true } | { ok: false; error: unknown },
  message: string,
  dateField: string,
): ActionResult {
  if (result.ok) return { ok: true, message }
  if (result.error === 'future_date') return refuseField(dateField, FUTURE_COPY)
  return { ok: false, error: mapAmendmentRefusal(result.error) }
}

const TRANSMITTAL_FORM = z.object({
  applicationId: applicationIdField(),
  transmittedOn: civilDate('the date it was sent'),
})

export async function recordTransmittalAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, TRANSMITTAL_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await recordTransmittal(db, actor, input, signal),
      'Sent to the legislative body.',
      'transmittedOn',
    ),
  )
}

const SCHEDULE_FORM = z.object({
  applicationId: applicationIdField(),
  hearingOn: civilDate('the date of the council hearing'),
})

export async function scheduleCouncilHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SCHEDULE_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await scheduleLegislativeHearing(db, actor, input, signal),
      'Council hearing set. Its notices are listed.',
      'hearingOn',
    ),
  )
}

const MOVE_FORM = z.object({
  legislativeHearingId: recordId('the council hearing'),
  hearingOn: civilDate('the new date of the council hearing'),
})

export async function moveCouncilHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, MOVE_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await moveLegislativeHearing(db, actor, input, signal),
      'Council hearing moved. Its notices are listed again for the new date.',
      'hearingOn',
    ),
  )
}

const HELD_FORM = z.object({
  legislativeHearingId: recordId('the council hearing'),
  heldOn: civilDate('the date the council hearing was held'),
})

export async function markCouncilHearingHeldAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, HELD_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await markLegislativeHearingHeld(db, actor, input, signal),
      'Council hearing recorded as held.',
      'heldOn',
    ),
  )
}
