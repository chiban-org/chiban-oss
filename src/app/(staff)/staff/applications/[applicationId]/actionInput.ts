import { z } from 'zod'
import type { GateResult } from '@/features/gates/evaluateGates'
import { trimmed } from '@/features/input/field'
import { inputField, optionalText, recordId, wholeNumber } from '@/features/input/schemas'
import { type ActionResult, errorCopy, text } from '@/server/actionRunner'
import { refuseField } from '@/server/formInput'
import { err, ok } from '@/types/result'

const MAX_ROW_VERSION = 2_147_483_647

export const applicationIdField = () => recordId('an application')

export const rowVersionField = () =>
  wholeNumber('the version of the application', { min: 1, max: MAX_ROW_VERSION })

export const APPLICATION_FORM = z.object({ applicationId: applicationIdField() })

export const DENIAL_REASON_MIN = 10

export const denialReasonField = () =>
  optionalText('a reason for the denial', { min: DENIAL_REASON_MIN, max: 2000 })

export const deciderField = () =>
  inputField((raw) => {
    const value = trimmed(raw)
    if (value === '') return ok(null)
    return z.uuid().safeParse(value).success ? ok(value) : err('Choose who decides.')
  })

export type FieldOf = Readonly<Record<string, string>>

export function outcome(
  result: { ok: true } | { ok: false; error: string },
  message: string,
  fieldOf: FieldOf = {},
): ActionResult {
  if (result.ok) return { ok: true, message }
  const copy = errorCopy(result.error)
  const field = fieldOf[result.error]
  return field === undefined ? { ok: false, error: copy } : refuseField(field, copy)
}

export function blockedGateCopy(results: readonly GateResult[]): string {
  return results
    .filter((g) => g.effective === 'blocked' && g.outcome.status !== 'pass')
    .map((g) => (g.outcome.status === 'pass' ? '' : g.outcome.reason))
    .join(' ')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const INVALID: ActionResult = { ok: false, error: errorCopy('invalid_input') }

export function idOf(formData: FormData, key = 'applicationId'): string | null {
  const value = text(formData, key)
  return UUID.test(value) ? value : null
}
