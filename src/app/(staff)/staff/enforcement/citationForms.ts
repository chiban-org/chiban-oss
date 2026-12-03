import { z } from 'zod'
import { FINAL_NOTICE_METHODS } from '@/db/schema'
import {
  checkbox,
  choice,
  civilDate,
  optionalChoice,
  optionalCivilDate,
  optionalMoneyCents,
  optionalText,
  recordId,
  requiredText,
} from '@/features/input/schemas'
import { CITATION_SERVICE_METHODS } from '@/features/packs/schema'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'
import type { CivilDate } from '@/types/civilDate'

const MINUTES_PER_HOUR = 60

function timeOfDay(noun: string) {
  return z
    .string({ error: `Enter ${noun}.` })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, `Enter ${noun} as hours and minutes, like 14:30.`)
    .transform((t) => Number(t.slice(0, 2)) * MINUTES_PER_HOUR + Number(t.slice(3, 5)))
}

export const issueCitationForm = (today: CivilDate) =>
  z.object({
    caseId: recordId('a case'),
    findingId: recordId('a finding'),
    fineEntryId: recordId('a fine schedule entry'),
    issuedOn: civilDate('the date issued', { latest: today }),
    issuedAt: timeOfDay('the time issued'),
    violatorName: requiredText('the name of the person cited', { max: 200 }),
    violatorAddress: requiredText('the address of the person cited', { max: 400 }),
    offenseOn: civilDate('the date of the offense', { latest: today }),
    offenseAt: timeOfDay('the time of the offense'),
    facts: requiredText('the facts of the offense', { max: 5000 }),
    serviceMethod: choice('how the citation was served', CITATION_SERVICE_METHODS),
    violatorAbsent: checkbox(),
    postingAttempts: optionalText('the earlier attempts to serve', { max: 2000 }),
    deliveredToName: requiredText('who received the copy for the town', { max: 200 }),
    deliveredOn: civilDate('the date the copy was delivered', { latest: today }),
  })

export const citationResponseForm = (today: CivilDate) =>
  z.object({
    citationId: recordId('a citation'),
    kind: choice('the response', ['paid', 'hearing_requested'] as const),
    receivedOn: civilDate('the date received', { latest: today }),
  })

export const withdrawCitationForm = z.object({
  citationId: recordId('a citation'),
  reason: requiredText('the reason', { max: 2000 }),
})

export const finalOrderNoticeForm = (today: CivilDate) =>
  z.object({
    finalOrderId: recordId('a final order'),
    sentOn: civilDate('the date sent', { latest: today }),
    method: choice('how it was sent', FINAL_NOTICE_METHODS),
    residentInformed: checkbox(),
  })

export const remedyResultForm = (today: CivilDate) =>
  z.object({
    finalOrderId: recordId('a final order'),
    remedied: choice('whether it was remedied', ['yes', 'no'] as const),
    on: civilDate('the date checked', { latest: today }),
  })

export const citationAppealForm = (today: CivilDate) =>
  z.object({
    finalOrderId: recordId('a final order'),
    filedOn: civilDate('the date the appeal was filed', { latest: today }),
  })

export const scheduleCitationHearingForm = z.object({
  citationId: recordId('a citation'),
  meetingId: recordId('a meeting'),
})

export const citationHearingNoticeForm = (today: CivilDate) =>
  z.object({
    hearingId: recordId('a hearing'),
    sentOn: civilDate('the date sent', { latest: today }),
    method: choice('how it was sent', FINAL_NOTICE_METHODS),
    residentInformed: checkbox(),
  })

export const recordCitationHearingForm = (today: CivilDate) =>
  z.object({
    hearingId: recordId('a hearing'),
    appeared: choice('whether the person appeared', ['yes', 'no'] as const),
    continuanceDeclined: checkbox(),
    outcome: optionalChoice('the outcome', ['upheld', 'dismissed'] as const),
    findings: optionalText('the findings', { max: 5000 }),
    orderIssuedOn: optionalCivilDate('the date of the order', { latest: today }),
    fine: optionalMoneyCents('the fine', { min: 1 }),
    remedyText: optionalText('the remedy', { max: 2000 }),
    remedyDueOn: optionalCivilDate('the remedy due date'),
    fineIfNotRemedied: optionalMoneyCents('the fine if not remedied', { min: 1 }),
  })

export const RESIDENT_NOT_CONFIRMED =
  'Confirm it was left with a resident 18 or older who was told what it says.'

export function residentRefusal(input: {
  method: (typeof FINAL_NOTICE_METHODS)[number]
  residentInformed: boolean
}): ActionResult | null {
  return input.method === 'left_at_residence' && !input.residentInformed
    ? refuseField('residentInformed', RESIDENT_NOT_CONFIRMED)
    : null
}
