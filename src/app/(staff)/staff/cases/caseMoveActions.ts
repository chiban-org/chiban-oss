'use server'

import { z } from 'zod'
import { inputField, wholeNumber } from '@/features/input/schemas'
import { recordId } from '@/features/input/text'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { decidedByField } from '@/features/lifecycle/panel/moveDeciderInput'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { err, ok } from '@/types/result'
import { recordPanelMove } from '../applications/[applicationId]/caseMoveRecord'
import { recordCaseMove } from './caseMoveRecord'

const MOVE_FORM = z.object({
  caseKind: inputField((raw) => {
    const parsed = z.enum(CASE_KINDS).safeParse(raw)
    return parsed.success ? ok(parsed.data) : err('Choose a case.')
  }),
  caseId: recordId('a case'),
  expectedRowVersion: wholeNumber('the version of the case', { min: 0, max: 2_147_483_647 }),
  transitionKey: inputField((raw) =>
    typeof raw === 'string' && raw !== '' ? ok(raw) : err('Choose a step.'),
  ),
  decidedBy: decidedByField(),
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

export async function recordCaseMoveAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, MOVE_FORM, async (ctx, input) => {
    const { caseKind, caseId, ...move } = input
    if (caseKind === 'application') {
      return await recordPanelMove(ctx, { ...move, applicationId: caseId }, new Date())
    }
    return await recordCaseMove(ctx, { ...move, ref: { kind: caseKind, id: caseId } }, new Date())
  })
}
