import type { TransitionError } from '@/features/applications/transition'
import type { ApplicationMoveError } from './applicationMoves'

const PASSED_ON: readonly string[] = [
  'forbidden',
  'invalid_transition',
  'stale_version',
  'fees_incomplete',
  'not_found',
  'parcel_held',
  'held_suspension',
]

export function transitionErrorOf(error: ApplicationMoveError): TransitionError {
  if (typeof error === 'object') return error
  return PASSED_ON.includes(error) ? (error as TransitionError) : 'invalid_transition'
}
