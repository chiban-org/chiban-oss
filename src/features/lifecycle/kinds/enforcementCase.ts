import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

const CASE_PAGE = 'from the enforcement case page'

export const ENFORCEMENT_CASE_OWNERS = new Map<MovePurpose, string>([
  ['enter_court', `Record the court referral with the counsel outcome ${CASE_PAGE}.`],
  ['close', `Close the case with its reason ${CASE_PAGE}.`],
  ['send_notice', `Send the notice of violation ${CASE_PAGE}.`],
  ['send_cure_notice', `Send the cure notice ${CASE_PAGE}.`],
  ['file_civil_action', `Record the civil action ${CASE_PAGE}.`],
])

export const ENFORCEMENT_CASE_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: ownedByPurpose(ENFORCEMENT_CASE_OWNERS),
}
