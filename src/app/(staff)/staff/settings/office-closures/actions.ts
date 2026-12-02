'use server'

import { revalidatePath } from 'next/cache'
import {
  addOneOffClosure,
  type ClosureError,
  type ClosureMoves,
  removeOneOffClosure,
  setHolidayObserved,
} from '@/features/officeClosures/changeClosures'
import {
  addTownLegalHoliday,
  removeTownLegalHoliday,
  setHolidayBookingClosed,
} from '@/features/officeClosures/townLegalHolidays'
import { formatCivilDate } from '@/lib/formatDate'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import {
  ADD_CLOSURE_FORM,
  ADD_TOWN_LEGAL_HOLIDAY_FORM,
  BOOKING_CLOSED_FORM,
  OBSERVE_HOLIDAY_FORM,
  REMOVE_CLOSURE_FORM,
} from './forms'

const PAGE = '/staff/settings/office-closures'

function refusal(error: ClosureError): Extract<ActionResult, { ok: false }> {
  switch (error) {
    case 'forbidden':
      return { ok: false, error: errorCopy('forbidden') }
    case 'reason_required':
      return refuseField('reason', 'Enter a reason.')
    case 'already_closed':
      return refuseField('closedOn', 'The office is already closed that day.')
    case 'not_found':
      return { ok: false, error: 'That closure has already been removed.' }
    case 'not_optional_holiday':
      return refuseField(
        'holidayKey',
        'The office does not choose whether to close on that holiday.',
      )
    case 'no_legal_holidays':
      return { ok: false, error: 'State law here has no legal holidays to add.' }
    case 'not_a_legal_holiday':
      return refuseField('holidayKey', 'That day is not a legal holiday.')
  }
}

function movedLater(moves: ClosureMoves): string {
  const count = moves.movedClocks + moves.movedDeadlines
  return `moved ${String(count)} ${count === 1 ? 'deadline' : 'deadlines'} later`
}

export async function addClosureAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    ADD_CLOSURE_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await addOneOffClosure(
        db,
        actor,
        { closedOn: input.closedOn, reason: input.reason },
        signal,
      )
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      return {
        ok: true,
        message: `Closed on ${formatCivilDate(input.closedOn)}, and ${movedLater(result.value)}.`,
      }
    },
    { lockedInDemo: true },
  )
}

export async function removeClosureAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    REMOVE_CLOSURE_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await removeOneOffClosure(db, actor, { closureId: input.closureId }, signal)
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      return { ok: true, message: 'Removed the closure.' }
    },
    { lockedInDemo: true },
  )
}

export async function setHolidayObservedAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    OBSERVE_HOLIDAY_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await setHolidayObserved(
        db,
        actor,
        { holidayKey: input.holidayKey, observed: input.observed },
        signal,
      )
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      return {
        ok: true,
        message: input.observed
          ? `The office now closes on that holiday, and ${movedLater(result.value)}.`
          : 'The office no longer closes on that holiday.',
      }
    },
    { lockedInDemo: true },
  )
}

export async function addTownLegalHolidayAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    ADD_TOWN_LEGAL_HOLIDAY_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await addTownLegalHoliday(
        db,
        actor,
        { closedOn: input.closedOn, reason: input.reason, closesBooking: input.closesBooking },
        signal,
      )
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      return {
        ok: true,
        message: `Added ${formatCivilDate(input.closedOn)} as a legal holiday, and ${movedLater(result.value)}.`,
      }
    },
    { lockedInDemo: true },
  )
}

export async function setHolidayBookingClosedAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    BOOKING_CLOSED_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await setHolidayBookingClosed(
        db,
        actor,
        { holidayKey: input.holidayKey, closed: input.closed },
        signal,
      )
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      revalidatePath('/staff/settings/state-law')
      return {
        ok: true,
        message: input.closed
          ? 'Inspections cannot be booked on that holiday.'
          : 'Inspections can be booked on that holiday.',
      }
    },
    { lockedInDemo: true },
  )
}

export async function removeTownLegalHolidayAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    REMOVE_CLOSURE_FORM,
    async ({ db, actor, signal }, input) => {
      const result = await removeTownLegalHoliday(db, actor, { closureId: input.closureId }, signal)
      if (!result.ok) return refusal(result.error)
      revalidatePath(PAGE)
      revalidatePath('/staff/settings/state-law')
      return { ok: true, message: 'Removed the legal holiday.' }
    },
    { lockedInDemo: true },
  )
}
