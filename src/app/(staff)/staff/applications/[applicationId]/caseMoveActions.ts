'use server'

import { z } from 'zod'
import { trimmed } from '@/features/input/field'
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
  decidedBy: inputField((raw) => {
    const value = trimmed(raw)
    if (value === '') return ok(null)
    return z.uuid().safeParse(value).success ? ok(value) : err('Choose who decides.')
  }),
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

const STAFF_DECISION_VALUES = ['acted_on', 'outcome', 'note']

export async function staffDecisionAction(formData: FormData): Promise<ActionResult> {
  const entries = [...formData.entries()]
  const forwarded = new FormData()
  for (const [key, value] of entries) {
    if (!STAFF_DECISION_VALUES.includes(key)) forwarded.append(key, value)
  }
  const values = Object.fromEntries(
    entries.filter(
      ([key, value]) => STAFF_DECISION_VALUES.includes(key) && typeof value === 'string',
    ),
  )
  forwarded.set('values', JSON.stringify(values))
  return await recordMoveAction(forwarded)
}
