import type { BlockedMove } from '@/features/lifecycle/blockedMoves'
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

type MoveHints = Pick<BlockedMove, 'reasons' | 'slotReasons'>

function hintsFor(error: MoveError, hints: MoveHints | undefined): readonly string[] {
  if (hints === undefined) return []
  if (error === 'forbidden') return hints.slotReasons
  return error === 'condition_unmet' || error === 'effect_failed' ? hints.reasons : []
}

export function moveRefusal(error: MoveError, hints: MoveHints | undefined): string {
  const reasons = hintsFor(error, hints)
  return reasons.length > 0 ? reasons.join(' ') : (COPY[error] ?? errorCopy(error))
}
