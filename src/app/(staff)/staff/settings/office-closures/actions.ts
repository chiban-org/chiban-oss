'use server'

import { revalidatePath } from 'next/cache'
import {
  addOneOffClosure,
  type ClosureError,
  type ClosureMoves,
  removeOneOffClosure,
  setHolidayObserved,
} from '@/features/officeClosures/changeClosures'
import { formatCivilDate } from '@/lib/formatDate'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { ADD_CLOSURE_FORM, OBSERVE_HOLIDAY_FORM, REMOVE_CLOSURE_FORM } from './forms'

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
