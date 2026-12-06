'use server'

import { z } from 'zod'
import { checkbox, optionalText, requiredText } from '@/features/input/schemas'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'

const LOCATION_FORM = z.object({
  applicationId: applicationIdField(),
  geographicDescription: optionalText('the geographic description', { max: 500 }),
  crossStreets: requiredText('the cross streets', { max: 300 }),
  atIntersection: checkbox(),
})

export async function recordPropertyLocationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, LOCATION_FORM, async ({ db, actor, signal }, input) => {
    const recorded = await recordPropertyLocation(db, actor, input, signal)
    if (recorded.ok) return { ok: true, message: 'Property location recorded for the notices.' }
    if (recorded.error === 'cross_streets_required') {
      return refuseField('crossStreets', 'Enter the cross streets.')
    }
    return { ok: false, error: errorCopy(recorded.error) }
  })
}
