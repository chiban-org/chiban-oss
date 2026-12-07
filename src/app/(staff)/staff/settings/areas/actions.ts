'use server'

import { revalidatePath } from 'next/cache'
import { assignParcelArea } from '@/features/areas/parcelAreas'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { ASSIGN_AREA_FORM } from './forms'

const PAGE = '/staff/settings/areas'

export async function assignAreaAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    ASSIGN_AREA_FORM,
    async ({ db, actor, signal }, input) => {
      const assigned = await assignParcelArea(db, actor, input, signal)
      if (assigned.ok) {
        revalidatePath(PAGE)
        return { ok: true, message: 'Saved the area for that parcel.' }
      }
      if (assigned.error === 'forbidden') return { ok: false, error: errorCopy('forbidden') }
      if (assigned.error === 'unknown_area') return refuseField('areaKind', 'Choose an area.')
      return refuseField(
        'validFrom',
        'The parcel is already in an area from that day or later. Choose a later day.',
      )
    },
    { lockedInDemo: true },
  )
}
