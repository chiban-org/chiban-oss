'use server'

import { z } from 'zod'
import { inputField, wholeNumber } from '@/features/input/schemas'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { err, ok } from '@/types/result'
import { applicationIdField } from './actionInput'
import { recordPanelMove } from './caseMoveRecord'

const MOVE_FORM = z.object({
  applicationId: applicationIdField(),
  expectedRowVersion: wholeNumber('the version of the case', { min: 1, max: 2_147_483_647 }),
  transitionKey: inputField((raw) =>
    typeof raw === 'string' && raw !== '' ? ok(raw) : err('Choose a step.'),
  ),
  values: inputField((raw) => {
    try {
      const parsed: unknown = JSON.parse(typeof raw === 'string' ? raw : '')
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? ok(parsed as Record<string, unknown>)
        : err('Check the form fields and try again.')
    } catch {
      return err('Check the form fields and try again.')
    }
  }),
})

export async function recordMoveAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    MOVE_FORM,
    async (ctx, input) => await recordPanelMove(ctx, input, new Date()),
  )
}
