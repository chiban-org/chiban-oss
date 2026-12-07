import { emitsFinalApproval } from '@/features/projects/finalApprovalEvent'
import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

const FINAL_APPROVAL_COPY = 'Record the last municipal approval on the board decision page.'

export const PROJECT_CASE_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: (transition) => (emitsFinalApproval(transition) ? FINAL_APPROVAL_COPY : null),
  decidesStaffPermission: emitsFinalApproval,
}
