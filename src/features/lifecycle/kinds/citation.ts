import { afterCitationMove } from '@/features/citations/citationMoveEffects'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

const SECTION = "from the case's citation section"

export const CITATION_OWNERS = new Map<MovePurpose, string>([
  ['respond', `Record the response ${SECTION}.`],
  ['schedule_hearing', `Schedule the hearing ${SECTION}.`],
  ['enter_order', `Record the hearing outcome ${SECTION}.`],
  ['withdraw', `Withdraw the citation ${SECTION}.`],
])

export const CITATION_HOOK: CaseKindHook = {
  recorderCapability: () => 'enforcement.manage',
  async afterMove(tx, move, signal) {
    await afterCitationMove(tx, move, signal)
    return ok(undefined)
  },
  ownedMoveCopy: ownedByPurpose(CITATION_OWNERS),
}
