'use server'

import { revalidatePath } from 'next/cache'
import {
  type AddFineEntryError,
  addFineEntry,
  type EndFineEntryError,
  endFineEntry,
  type FineModel,
} from '@/features/citations/fineSchedule'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { ADD_FINE_ENTRY_FORM, END_FINE_ENTRY_FORM } from './forms'

const PAGE = '/staff/settings/citation-fines'

type Failure = Extract<ActionResult, { ok: false }>

function addRefusal(error: AddFineEntryError): Failure {
  switch (error) {
    case 'forbidden':
      return { ok: false, error: errorCopy('forbidden') }
    case 'no_citation_rule':
      return { ok: false, error: 'State law here gives the town no citation fines to set.' }
    case 'unknown_offer':
      return refuseField('offerKey', 'Choose one of the groups of violations listed.')
    case 'not_confirmed':
      return refuseField(
        'civilOffenseConfirmed',
        'Confirm the ordinance says each violation is a civil offense.',
      )
    case 'invalid_fine':
      return refuseField(
        'contestedMax',
        'The most the board may impose must be more than the fine if not contested.',
      )
  }
}

function endRefusal(error: EndFineEntryError): Failure {
  switch (error) {
    case 'forbidden':
      return { ok: false, error: errorCopy('forbidden') }
    case 'not_found':
      return { ok: false, error: 'That fine is no longer in the schedule.' }
    case 'already_ended':
      return { ok: false, error: 'That fine already has an end date.' }
    case 'before_start':
      return refuseField('effectiveTo', 'Choose a day after the fine took effect.')
  }
}

function fineModel(input: {
  model: 'single' | 'two_fines'
  fine: number | null
  uncontestedFine: number | null
  contestedMax: number | null
}): FineModel | Failure {
  if (input.model === 'single') {
    return input.fine === null
      ? refuseField('fine', 'Enter the fine.')
      : { kind: 'single', fineCents: input.fine }
  }
  if (input.uncontestedFine === null) {
    return refuseField('uncontestedFine', 'Enter the fine if not contested.')
  }
  if (input.contestedMax === null) {
    return refuseField('contestedMax', 'Enter the most the board may impose.')
  }
  return {
    kind: 'two_fines',
    uncontestedFineCents: input.uncontestedFine,
    contestedMaxCents: input.contestedMax,
  }
}

export async function addFineEntryAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ADD_FINE_ENTRY_FORM, async ({ db, actor, signal }, input) => {
    const fine = fineModel(input)
    if ('ok' in fine) return fine
    const result = await addFineEntry(
      db,
      actor,
      {
        offerKey: input.offerKey,
        ordinanceSection: input.ordinanceSection,
        label: input.label,
        fine,
        effectiveFrom: input.effectiveFrom,
        civilOffenseConfirmed: input.civilOffenseConfirmed,
      },
      signal,
    )
    if (!result.ok) return addRefusal(result.error)
    revalidatePath(PAGE)
    return { ok: true, message: `Added ${input.ordinanceSection} to the fine schedule.` }
  })
}

export async function endFineEntryAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, END_FINE_ENTRY_FORM, async ({ db, actor, signal }, input) => {
    const result = await endFineEntry(db, actor, input, signal)
    if (!result.ok) return endRefusal(result.error)
    revalidatePath(PAGE)
    return { ok: true, message: 'Set the end date for that fine.' }
  })
}
