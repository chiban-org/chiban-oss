import { eq } from 'drizzle-orm'
import { type InspectionCancelReason, inspections } from '@/db/schema'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

const INSPECTION_OWNERS = new Map<MovePurpose, string>([
  ['book', 'Schedule the inspection from the inspection page.'],
  ['cancel', 'Cancel the inspection from the inspection page.'],
  ['record_result', 'Record the result from the inspection page.'],
])

const CANCELLING: readonly MovePurpose[] = ['cancel', 'cancel_for_permit']

export const INSPECTION_HOOK: CaseKindHook = {
  async afterMove(tx, move) {
    const purpose = move.transition.purpose
    if (purpose !== undefined && CANCELLING.includes(purpose) && move.outcome !== null) {
      await tx
        .update(inspections)
        .set({ cancelReason: move.outcome as InspectionCancelReason })
        .where(eq(inspections.id, move.case.id))
    }
    return ok(undefined)
  },
  ownedMoveCopy: ownedByPurpose(INSPECTION_OWNERS),
  recorderCapability: (t) =>
    t.action.type === 'inspection_result' ? 'inspection.record' : 'inspection.schedule',
}
