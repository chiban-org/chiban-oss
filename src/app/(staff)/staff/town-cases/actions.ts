'use server'

import { revalidatePath } from 'next/cache'
import { openTownCase } from '@/features/townCases/townCases'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { OPEN_TOWN_CASE_FORM } from './forms'

const PAGE = '/staff/town-cases'

export async function openTownCaseAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    OPEN_TOWN_CASE_FORM,
    async ({ db, actor, signal }, input) => {
      const opened = await openTownCase(db, actor, input, signal)
      if (opened.ok) {
        revalidatePath(PAGE)
        return { ok: true, message: 'Opened the town case.', createdId: opened.value.townCaseId }
      }
      if (opened.error === 'forbidden') return { ok: false, error: errorCopy('forbidden') }
      return refuseField('lifecycleKey', 'Choose a kind of town case.')
    },
    { lockedInDemo: true },
  )
}
