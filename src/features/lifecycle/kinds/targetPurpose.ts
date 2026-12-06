import { AppError, ErrorIds } from '@/constants/errorIds'
import { CLOSURES_REVOKING_APPROVAL } from '@/features/applications/closureReasons'
import type { CoreState } from '@/features/applications/states'
import type { MovePurpose } from '@/features/lifecycle/purposes'

export interface TargetMove {
  purpose: MovePurpose
  coreTarget: CoreState
  outcome?: string
}

const TARGET_MOVES: Partial<Record<CoreState, TargetMove>> = {
  under_review: { purpose: 'complete', coreTarget: 'under_review' },
  decided: { purpose: 'decide', coreTarget: 'decided', outcome: 'approved' },
  denied: { purpose: 'decide', coreTarget: 'denied', outcome: 'denied' },
  issued: { purpose: 'issue', coreTarget: 'issued' },
  suspended: { purpose: 'suspend', coreTarget: 'suspended' },
  closed: { purpose: 'close', coreTarget: 'closed' },
  withdrawn: { purpose: 'withdraw', coreTarget: 'withdrawn' },
  expired: { purpose: 'expire', coreTarget: 'expired' },
}

export function targetMove(to: CoreState, closureReason?: string): TargetMove | null {
  if (
    to === 'closed' &&
    closureReason !== undefined &&
    CLOSURES_REVOKING_APPROVAL.includes(closureReason)
  ) {
    return { purpose: 'revoke', coreTarget: 'closed' }
  }
  return TARGET_MOVES[to] ?? null
}

export function requireTargetMove(to: CoreState, closureReason?: string): TargetMove {
  const move = targetMove(to, closureReason)
  if (move === null) throw new AppError(ErrorIds.DB_INVARIANT, `no move enters ${to}`)
  return move
}
