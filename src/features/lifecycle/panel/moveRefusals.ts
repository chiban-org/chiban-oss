import type { MoveError } from '@/features/lifecycle/runner/types'
import { errorCopy } from '@/server/actionRunner'

const COPY: Readonly<Partial<Record<MoveError, string>>> = {
  invalid_transition: 'That step is not available from the current state.',
  blocked_by_hold: 'A hold on this case blocks this step.',
  switch_off: 'This step is turned off for this town.',
  condition_unmet: 'This step is not available yet.',
  effect_failed: 'This step could not be completed.',
  payload_invalid: 'Check the form fields and try again.',
}

export function moveRefusal(error: MoveError, reasons: readonly string[]): string {
  if ((error === 'condition_unmet' || error === 'effect_failed') && reasons.length > 0) {
    return reasons.join(' ')
  }
  return COPY[error] ?? errorCopy(error)
}
