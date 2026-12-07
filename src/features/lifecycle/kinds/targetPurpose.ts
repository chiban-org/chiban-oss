import { AppError, ErrorIds } from '@/constants/errorIds'
import { CLOSURES_REVOKING_APPROVAL } from '@/features/applications/closureReasons'
import type { MovePurpose } from '@/features/lifecycle/purposes'

export interface TargetMove {
  purpose: MovePurpose
  outcome?: string
}

export type MoveTarget =
  | 'under_review'
  | 'decided'
  | 'denied'
  | 'issued'
  | 'suspended'
  | 'closed'
  | 'withdrawn'
  | 'expired'

const TARGET_MOVES: Readonly<Record<MoveTarget, TargetMove>> = {
  under_review: { purpose: 'complete' },
  decided: { purpose: 'decide', outcome: 'approved' },
  denied: { purpose: 'decide', outcome: 'denied' },
  issued: { purpose: 'issue' },
  suspended: { purpose: 'suspend' },
  closed: { purpose: 'close' },
  withdrawn: { purpose: 'withdraw' },
  expired: { purpose: 'expire' },
}

const isMoveTarget = (to: string): to is MoveTarget => Object.hasOwn(TARGET_MOVES, to)

export function targetMove(to: string, closureReason?: string): TargetMove | null {
  if (
    to === 'closed' &&
    closureReason !== undefined &&
    CLOSURES_REVOKING_APPROVAL.includes(closureReason)
  ) {
    return { purpose: 'revoke' }
  }
  return isMoveTarget(to) ? TARGET_MOVES[to] : null
}

export function requireTargetMove(to: MoveTarget, closureReason?: string): TargetMove {
  const move = targetMove(to, closureReason)
  if (move === null) throw new AppError(ErrorIds.DB_INVARIANT, `no move enters ${to}`)
  return move
}
