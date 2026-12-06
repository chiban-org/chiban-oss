'use server'

import { z } from 'zod'
import { requiredStartTime } from '@/features/boards/meetingTime'
import {
  markLegislativeHearingHeld,
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/hearings/legislativeHearings'
import { civilDate, recordId, requiredText } from '@/features/input/schemas'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'

const FUTURE_COPY = 'Enter a date that is today or earlier.'

function settled(
  result: { ok: true } | { ok: false; error: unknown },
  message: string,
  dateField: string,
): ActionResult {
  if (result.ok) return { ok: true, message }
  if (result.error === 'future_date') return refuseField(dateField, FUTURE_COPY)
  return { ok: false, error: moveProblemCopy(String(result.error)) }
}

const SCHEDULE_FORM = z.object({
  applicationId: applicationIdField(),
  hearingOn: civilDate('the date of the council hearing'),
  startsAt: requiredStartTime('the start time of the council hearing'),
  location: requiredText('the place of the council hearing', { max: 200 }),
})

export async function scheduleCouncilHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SCHEDULE_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await scheduleLegislativeHearing(
        db,
        actor,
        {
          applicationId: input.applicationId,
          hearingOn: input.hearingOn,
          startsAtMinute: input.startsAt,
          location: input.location,
        },
        signal,
      ),
      'Council hearing set. Its notices are listed on this page.',
      'hearingOn',
    ),
  )
}

const MOVE_FORM = z.object({
  legislativeHearingId: recordId('the council hearing'),
  hearingOn: civilDate('the new date of the council hearing'),
  startsAt: requiredStartTime('the start time of the council hearing'),
  location: requiredText('the place of the council hearing', { max: 200 }),
})

export async function moveCouncilHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, MOVE_FORM, async ({ db, actor, signal }, input) =>
    settled(
      await moveLegislativeHearing(
        db,
        actor,
        {
          legislativeHearingId: input.legislativeHearingId,
          hearingOn: input.hearingOn,
          startsAtMinute: input.startsAt,
          location: input.location,
        },
        signal,
      ),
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
