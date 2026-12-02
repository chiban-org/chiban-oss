import { z } from 'zod'
import { checkbox, civilDate, recordId, requiredText } from '@/features/input/schemas'

export const MAX_REASON_LENGTH = 200

export const ADD_CLOSURE_FORM = z.object({
  closedOn: civilDate('the day the office is closed'),
  reason: requiredText('a reason', { max: MAX_REASON_LENGTH }),
})

export const REMOVE_CLOSURE_FORM = z.object({ closureId: recordId('a closure') })

export const OBSERVE_HOLIDAY_FORM = z.object({
  holidayKey: requiredText('a holiday', { max: 64 }),
  observed: checkbox(),
})

export const ADD_TOWN_LEGAL_HOLIDAY_FORM = z.object({
  closedOn: civilDate('the day the Governor proclaimed'),
  reason: requiredText('a reason', { max: MAX_REASON_LENGTH }),
  closesBooking: checkbox(),
})

export const BOOKING_CLOSED_FORM = z.object({
  holidayKey: requiredText('a holiday', { max: 64 }),
  closed: checkbox(),
})
