import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

const INSPECTION_OWNERS = new Map<MovePurpose, string>([
  ['book', 'Schedule the inspection from the inspection page.'],
  ['cancel', 'Cancel the inspection from the inspection page.'],
  ['record_result', 'Record the result from the inspection page.'],
])

export const INSPECTION_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: ownedByPurpose(INSPECTION_OWNERS),
  recorderCapability: (t) =>
    t.action.type === 'inspection_result' ? 'inspection.record' : 'inspection.schedule',
}
