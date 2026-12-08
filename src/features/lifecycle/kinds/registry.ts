import type { Capability } from '@/constants/capabilities'
import type { DbOrTx, Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import type { DisclosureAudience } from '@/features/disclosure/clearedFields'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { INSTRUMENT_HOOK } from '@/features/money/instrumentHook'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import type { CaseStatus } from '../caseStatus'
import type { DeciderRef, MoveError } from '../runner/types'
import type { CaseRow } from '../store/caseRow'
import { APPEAL_HOOK } from './appeal'
import { APPLICATION_HOOK } from './application'
import { CITATION_HOOK } from './citation'
import { ENFORCEMENT_CASE_HOOK } from './enforcementCase'
import { ENFORCEMENT_ORDER_HOOK } from './enforcementOrder'
import { INSPECTION_HOOK } from './inspection'
import { PROJECT_CASE_HOOK } from './projectCase'
import { RECORDS_REQUEST_HOOK } from './recordsRequest'
import { TOWN_CASE_HOOK } from './townCase'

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

export type OpenError = 'fees_incomplete' | 'not_allowed_in_area'

export interface CaseKindHook {
  open?: (
    tx: Tx,
    ref: CaseRef,
    input: { onDate: CivilDate; actor: AnyActor },
    signal: AbortSignal,
  ) => Promise<Result<void, OpenError>>
  ownedMoveCopy?: (transition: LifecycleTransition) => string | null
  status?: (row: CaseRow) => CaseStatus
  decidesStaffPermission?: (transition: LifecycleTransition) => boolean
  staffMayList?: (
    db: DbOrTx,
    actor: Actor,
    listed: { ref: CaseRef; transition: LifecycleTransition },
    signal: AbortSignal,
  ) => Promise<boolean>
  closureKeepsFollowUps?: (kindInput: unknown) => boolean
  recorderCapability?: (transition: LifecycleTransition) => Capability
  beforeDisclose?: (
    tx: Tx,
    ref: CaseRef,
    signal: AbortSignal,
  ) => Promise<Result<void, 'summary_missing' | 'review_incomplete'>>
  clearedFields?: (
    db: DbOrTx,
    ref: CaseRef,
    audience: DisclosureAudience,
    signal: AbortSignal,
  ) => Promise<Record<string, unknown>>
  beforeMove?: (tx: Tx, move: PendingMove, signal: AbortSignal) => Promise<Result<void, MoveError>>
  afterMove(
    tx: Tx,
    move: RecordedMove,
    signal: AbortSignal,
  ): Promise<Result<void, 'fees_incomplete'>>
}

export const CASE_KIND_HOOKS: Partial<Record<CaseKind, CaseKindHook>> = {
  application: APPLICATION_HOOK,
  enforcement_case: ENFORCEMENT_CASE_HOOK,
  enforcement_order: ENFORCEMENT_ORDER_HOOK,
  citation: CITATION_HOOK,
  inspection: INSPECTION_HOOK,
  records_request: RECORDS_REQUEST_HOOK,
  appeal: APPEAL_HOOK,
  project_case: PROJECT_CASE_HOOK,
  town_case: TOWN_CASE_HOOK,
  recorded_instrument: INSTRUMENT_HOOK,
}
