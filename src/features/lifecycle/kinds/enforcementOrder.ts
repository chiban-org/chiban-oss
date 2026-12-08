import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

export const ENFORCEMENT_ORDER_OWNERS = new Map<MovePurpose, string>([
  ['issue_order', "Issue the order from the case's orders section."],
  ['discard', "Discard the draft order from the case's orders section."],
  ['record_service', "Record service from the order's service form."],
  ['answer', "Record the answer from the order's service form."],
  ['court_filing', "Record the court filing from the order's court form."],
  ['enter_judgment', "Record the judgment from the order's court form."],
])

export const ENFORCEMENT_ORDER_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: ownedByPurpose(ENFORCEMENT_ORDER_OWNERS),
}
