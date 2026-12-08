import { eq } from 'drizzle-orm'
import type { Capability } from '@/constants/capabilities'
import type { Tx } from '@/db/client'
import { enforcementOrders } from '@/db/schema'
import { stayFor } from '@/features/enforcement/stay'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { MoveError } from '../runner/types'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook, PendingMove } from './registry'

export const ENFORCEMENT_ORDER_OWNERS: ReadonlyMap<MovePurpose, string> = new Map<
  MovePurpose,
  string
>([
  ['issue_order', "Issue the order from the case's orders section."],
  ['discard', "Discard the draft order from the case's orders section."],
  ['record_service', "Record service from the order's service form."],
  ['answer', "Record the answer from the order's service form."],
  ['court_filing', "Record the court filing from the order's court form."],
  ['enter_judgment', "Record the judgment from the order's court form."],
])

const SERVICE_PURPOSES: readonly MovePurpose[] = [
  'record_service',
  'serve',
  'answer',
  'court_filing',
  'enter_judgment',
]
const STAYED_PURPOSES: readonly MovePurpose[] = ['issue_order', 'court_filing']

function recorderCapability(transition: LifecycleTransition): Capability {
  if (transition.purpose === 'issue_order') return 'enforcement.issue_order'
  if (transition.purpose !== undefined && SERVICE_PURPOSES.includes(transition.purpose)) {
    return 'enforcement.record_service'
  }
  return 'enforcement.manage'
}

function actualOn(move: PendingMove): CivilDate {
  const input = move.kindInput
  if (typeof input !== 'object' || input === null || !('actualOn' in input)) return move.effectiveOn
  return typeof input.actualOn === 'string' ? (input.actualOn as CivilDate) : move.effectiveOn
}

async function beforeMove(
  tx: Tx,
  move: PendingMove,
  signal: AbortSignal,
): Promise<Result<void, MoveError>> {
  const purpose = move.transition.purpose
  if (purpose === undefined || !STAYED_PURPOSES.includes(purpose)) return ok(undefined)
  const [order] = await tx
    .select({ caseId: enforcementOrders.caseId })
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, move.case.id))
  if (order === undefined) return ok(undefined)
  const stay = await stayFor(tx, order.caseId, actualOn(move), signal)
  return stay.stayed ? err('blocked_by_hold') : ok(undefined)
}

export const ENFORCEMENT_ORDER_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  beforeMove,
  recorderCapability,
  ownedMoveCopy: ownedByPurpose(ENFORCEMENT_ORDER_OWNERS),
}
