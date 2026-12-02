'use server'

import { z } from 'zod'
import { checkbox } from '@/features/input/schemas'
import { setResidencyStatementRequired } from '@/features/rtk/residencySetting'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { recordsOutcome } from '@/server/recordsAction'

const ResidencyForm = z.object({ required: checkbox() })

export async function setResidencyStatementAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    ResidencyForm,
    async ({ db, actor, signal }, input) => {
      const result = await setResidencyStatementRequired(db, actor, input.required, signal)
      return recordsOutcome(
        result,
        input.required
          ? 'The online request form now requires a residency statement.'
          : 'The online request form no longer requires a residency statement.',
      )
    },
    { lockedInDemo: true },
  )
}
