'use server'

import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import type { Db } from '@/db/client'
import { parcels } from '@/db/schema'
import {
  findParcel,
  type ParcelLookupError,
  parcelForLocation,
  setCaseParcel,
} from '@/features/enforcement/caseParcel'
import { closeCase, moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { submitComplaint } from '@/features/enforcement/complaints'
import { openCaseFromHeldComplaint } from '@/features/enforcement/heldComplaints'
import { REPEAT_SUBMIT_WINDOW_SECONDS } from '@/features/enforcement/openCaseReuse'
import { displayIdsFor } from '@/features/parcels/displayId'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { runStaffFormToday } from '@/server/formInputToday'
import { err, ok, type Result } from '@/types/result'
import {
  CASE_MOVE_FORM,
  closeCaseForm,
  OPEN_CASE_FORM,
  OPEN_HELD_COMPLAINT_FORM,
  SET_CASE_PARCEL_FORM,
  STAFF_COMPLAINT_FORM,
} from './caseForms'
import { settled } from './enforcementResult'

const PARCEL_FIELD = { parcel_not_found: 'parcelRef', parcel_ambiguous: 'parcelRef' }

const NO_LOCATION = 'Enter where the property is, or pick a parcel.'

const COMPLAINT_HELD =
  'Complaint recorded. The parcel is in an area where the town does not take enforcement cases, so it is held for staff below the case list.'

interface Place {
  locationText: string
  parcelId: string | undefined
}

async function parcelFor(
  db: Db,
  input: { parcelRef: string | null; locationText: string | null },
  signal: AbortSignal,
): Promise<Result<string | undefined, ParcelLookupError>> {
  if (input.parcelRef === null) {
    return ok(await parcelForLocation(db, input.locationText ?? '', signal))
  }
  return await findParcel(db, input.parcelRef, signal)
}

async function parcelLocation(db: Db, parcelId: string | undefined): Promise<string | null> {
  if (parcelId === undefined) return null
  const [row] = await db
    .select({ siteAddress: parcels.siteAddress })
    .from(parcels)
    .where(eq(parcels.id, parcelId))
  const address = row?.siteAddress?.trim() ?? ''
  if (address !== '') return address
  return (await displayIdsFor(db, [parcelId])).get(parcelId) ?? null
}

async function placeFor(
  db: Db,
  input: { parcelRef: string | null; locationText: string | null },
  signal: AbortSignal,
): Promise<Result<Place, ParcelLookupError | 'no_location'>> {
  if (input.locationText === null && input.parcelRef === null) return err('no_location')
  const parcel = await parcelFor(db, input, signal)
  if (!parcel.ok) return parcel
  const locationText = input.locationText ?? (await parcelLocation(db, parcel.value))
  if (locationText === null) return err('no_location')
  return ok({ locationText, parcelId: parcel.value })
}

function placeRefusal(error: ParcelLookupError | 'no_location'): ActionResult {
  return error === 'no_location'
    ? refuseField('locationText', NO_LOCATION)
    : settled(err(error), '', PARCEL_FIELD)
}

export async function openCaseAction(formData: FormData): Promise<ActionResult> {
  const outcome: { caseId?: string } = {}
  const result = await runStaffForm(
    formData,
    OPEN_CASE_FORM,
    async ({ db, actor, signal }, input) => {
      const place = await placeFor(db, input, signal)
      if (!place.ok) return placeRefusal(place.error)
      const { locationText, parcelId } = place.value
      const opened = await openEnforcementCase(
        db,
        actor,
        { locationText, ...(parcelId === undefined ? {} : { parcelId }) },
        signal,
        new Date(),
        { reuseWithinSeconds: REPEAT_SUBMIT_WINDOW_SECONDS },
      )
      if (opened.ok) outcome.caseId = opened.value.caseId
      return settled(opened, 'Case opened.')
    },
  )
  if (result.ok && outcome.caseId !== undefined) redirect(`/staff/enforcement/${outcome.caseId}`)
  return result
}

export async function openHeldComplaintAction(formData: FormData): Promise<ActionResult> {
  const outcome: { caseId?: string } = {}
  const result = await runStaffForm(
    formData,
    OPEN_HELD_COMPLAINT_FORM,
    async ({ db, actor, signal }, input) => {
      const opened = await openCaseFromHeldComplaint(db, actor, input, signal)
      if (opened.ok) outcome.caseId = opened.value.caseId
      return settled(opened, 'Case opened.')
    },
  )
  if (result.ok && outcome.caseId !== undefined) redirect(`/staff/enforcement/${outcome.caseId}`)
  return result
}

export async function setCaseParcelAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SET_CASE_PARCEL_FORM, async ({ db, actor, signal }, input) =>
    settled(await setCaseParcel(db, actor, input, signal), 'Parcel linked.', PARCEL_FIELD),
  )
}

export async function staffComplaintAction(formData: FormData): Promise<ActionResult> {
  const outcome: { caseId?: string } = {}
  const result = await runStaffForm(
    formData,
    STAFF_COMPLAINT_FORM,
    async ({ db, actor, signal }, input) => {
      const place = await placeFor(db, input, signal)
      if (!place.ok) return placeRefusal(place.error)
      const { locationText, parcelId } = place.value
      const recorded = await submitComplaint(
        db,
        actor,
        {
          channel: 'staff_entry',
          locationText,
          description: input.description,
          ...(parcelId === undefined ? {} : { parcelId }),
          ...(input.name === null ? {} : { name: input.name }),
          ...(input.phone === null ? {} : { phone: input.phone }),
          ...(input.email === null ? {} : { email: input.email }),
        },
        { signal },
      )
      if (recorded.ok && recorded.value.caseId !== null) outcome.caseId = recorded.value.caseId
      const held = recorded.ok && recorded.value.heldComplaintId !== null
      return settled(recorded, held ? COMPLAINT_HELD : 'Complaint recorded.')
    },
  )
  if (result.ok && outcome.caseId !== undefined) redirect(`/staff/enforcement/${outcome.caseId}`)
  return result
}

export async function caseMoveAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, CASE_MOVE_FORM, async ({ db, actor, signal }, input) => {
    const changed = await moveEnforcementCase(
      db,
      actor,
      {
        caseId: input.caseId,
        purpose: input.purpose,
        expectedRowVersion: input.expectedRowVersion,
        ...(input.reason === null ? {} : { reason: input.reason }),
      },
      signal,
    )
    return settled(changed, 'Status changed.', {
      reason_required: 'reason',
      invalid_transition: 'purpose',
      finding_required: 'purpose',
    })
  })
}

export async function closeCaseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffFormToday(formData, closeCaseForm, async ({ db, actor, signal }, input) =>
    settled(await closeCase(db, actor, input, signal), 'Case closed.', {
      reason_required: 'reason',
      invalid_transition: 'closedOn',
      date_out_of_range: 'closedOn',
    }),
  )
}
