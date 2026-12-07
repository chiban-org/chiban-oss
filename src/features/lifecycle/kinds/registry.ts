import type { DbOrTx, Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import type { DeciderRef, MoveError } from '../runner/types'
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
  byLawClock: { ruleKey: string; dueOn: CivilDate } | null
  recordedAt: Date
  kindInput: unknown
}

export interface PendingMove {
  case: CaseRef
  lifecycle: Lifecycle
  transition: LifecycleTransition
  fromState: string
  fromCategory: StateCategory
  toCategory: StateCategory
  byLaw: boolean
  effectiveOn: CivilDate
  recordedBy: AnyActor
  decidedBy: DeciderRef
  kindInput: unknown
}

export interface CaseKindHook {
  decidesStaffPermission?: (transition: LifecycleTransition) => boolean
  staffMayList?: (
    db: DbOrTx,
    actor: Actor,
    listed: { ref: CaseRef; transition: LifecycleTransition },
    signal: AbortSignal,
  ) => Promise<boolean>
  closureKeepsFollowUps?: (kindInput: unknown) => boolean
  beforeMove?: (tx: Tx, move: PendingMove, signal: AbortSignal) => Promise<Result<void, MoveError>>
  afterMove(
    tx: Tx,
    move: RecordedMove,
    signal: AbortSignal,
  ): Promise<Result<void, 'fees_incomplete'>>
}

export const CASE_KIND_HOOKS: Partial<Record<CaseKind, CaseKindHook>> = {
  application: APPLICATION_HOOK,
}
