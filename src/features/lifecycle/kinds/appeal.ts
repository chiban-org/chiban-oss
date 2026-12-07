import { appealOwnedMoveCopy } from '@/features/appeals/appealOwnedMoves'
import { appealAfterMove } from '@/features/appeals/challengeOpening'
import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const APPEAL_HOOK: CaseKindHook = {
  async afterMove(tx, move, signal) {
    await appealAfterMove(tx, move, signal)
    return ok(undefined)
  },
  ownedMoveCopy: appealOwnedMoveCopy,
  decidesStaffPermission: (transition) => appealOwnedMoveCopy(transition) !== null,
}
