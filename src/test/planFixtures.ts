import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { planWork } from '@/features/applications/plan/pinnedPlan'
import { loadPlanInput } from '@/features/applications/plan/planInput'
import type {
  PlanBoard,
  PlanView,
  WorkPlan,
  WorkPlanExtras,
} from '@/features/applications/plan/planTypes'
import type { Actor } from '@/features/auth/actor'

const signal = new AbortController().signal

export async function planOfApplication(
  db: DbOrTx,
  viewer: Actor,
  planned: { view: PlanView & { id: string }; board: PlanBoard | null; extras: WorkPlanExtras },
  now: Date = new Date(),
): Promise<WorkPlan> {
  const input = await loadPlanInput(db, {
    ref: { kind: 'application', id: planned.view.id },
    viewer,
    signal,
    now,
  })
  if (input === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no plan input for ${planned.view.id}`)
  }
  return planWork(planned.view, planned.board, planned.extras, input)
}
