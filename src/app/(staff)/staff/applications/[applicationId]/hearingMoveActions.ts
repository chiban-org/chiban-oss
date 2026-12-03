'use server'

import { z } from 'zod'
import { boardErrorCopy } from '@/features/boards/errorCopy'
import { moveHearing } from '@/features/hearings/moveHearing'
import { recordId } from '@/features/input/schemas'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'

const MOVE_COPY: Readonly<Record<string, string>> = {
  not_scheduled: 'Only a scheduled hearing can be moved.',
  same_date: 'Choose a meeting on a different date.',
  not_map_amendment: 'Only a map amendment hearing can be moved to another meeting.',
}

const MOVE_FORM = z.object({
  hearingId: recordId('the hearing'),
  toMeetingId: recordId('the new meeting'),
})

export async function moveHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, MOVE_FORM, async ({ db, actor, signal }, input) => {
    const moved = await moveHearing(db, actor, input, signal)
    if (moved.ok) {
      return { ok: true, message: 'Hearing moved. Its notices are listed again for the new date.' }
    }
    const error = moved.error
    return { ok: false, error: MOVE_COPY[error] ?? boardErrorCopy(error) }
  })
}
