import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import { APPLICATION_HOOK } from './application'

export interface RecordedMove {
  case: CaseRef
  transitionId: string
  lifecycle: Lifecycle
  transition: LifecycleTransition
  fromState: string
  toState: string | null
  fromCategory: StateCategory
  toCategory: StateCategory
  outcome: string | null
  byLaw: boolean
  recordedBy: AnyActor
  effectiveOn: CivilDate
  firedOn: CivilDate | null
  recordedAt: Date
}

export interface PlannedMove {
  case: CaseRef
  fromCategory: StateCategory
  toCategory: StateCategory
  byLaw: boolean
  effectiveOn: CivilDate
}

export interface CaseKindHook {
  admits?: (tx: Tx, move: PlannedMove, signal: AbortSignal) => Promise<boolean>
  afterMove(
    tx: Tx,
    move: RecordedMove,
    signal: AbortSignal,
  ): Promise<Result<void, 'fees_incomplete'>>
}

export const CASE_KIND_HOOKS: Partial<Record<CaseKind, CaseKindHook>> = {
  application: APPLICATION_HOOK,
}
