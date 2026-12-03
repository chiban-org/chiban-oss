'use server'

import { z } from 'zod'
import { requiredStartTime } from '@/features/boards/meetingTime'
import { parseConditions } from '@/features/decisions/formParsing'
import {
  choice,
  civilDate,
  optionalText,
  recordId,
  requiredText,
  wholeNumber,
} from '@/features/input/schemas'
import {
  markLegislativeHearingHeld,
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import {
  LEGISLATIVE_PATHS,
  LEGISLATIVE_RESULTS,
  PLAN_FINDINGS,
} from '@/features/mapAmendments/recommendationTypes'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { optionalRecordId } from '../../boards/formFields'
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
      'Council hearing set. Its notices are listed under the map amendment.',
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

const ACTION_FORM = z.object({
  applicationId: applicationIdField(),
  votedOn: civilDate('the date of the final vote'),
  result: choice('an action', LEGISLATIVE_RESULTS),
  path: choice('how the body decided', LEGISLATIVE_PATHS),
  legislativeHearingId: optionalRecordId('the council hearing'),
  votesYes: wholeNumber('the votes for', { min: 0, max: 1000 }),
  votesNo: wholeNumber('the votes against', { min: 0, max: 1000 }),
  bodySize: wholeNumber('the members of the body', { min: 1, max: 1000 }),
  conditions: optionalText('the conditions', { max: 10000 }).transform((v) =>
    parseConditions(v ?? ''),
  ),
  findings: optionalText('the findings', { max: 10000 }),
  planFinding: choice('a finding on the plan', ['', ...PLAN_FINDINGS] as const),
})

export async function recordLegislativeActionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ACTION_FORM, async ({ db, actor, signal }, input) => {
    const { legislativeHearingId, planFinding, findings, ...rest } = input
    return settled(
      await recordLegislativeAction(
        db,
        actor,
        {
          ...rest,
          ...(legislativeHearingId === null ? {} : { legislativeHearingId }),
          planFinding: planFinding === '' ? null : planFinding,
          findings: findings ?? '',
        },
        signal,
      ),
      'Legislative action recorded. The court appeal period has started.',
      'votedOn',
    )
  })
}
