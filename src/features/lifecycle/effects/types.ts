import type { z } from 'zod'
import type { Tx } from '@/db/client'
import type { clocks } from '@/db/schema/clocks'
import type { AnyActor } from '@/features/audit/actorRef'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { VocabularyEffectError } from '@/features/lifecycle/vocabulary'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { AnyOf } from '@/features/packs/schema/vocabulary/types'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import type { EffectSpec } from './params'

export type ClockRow = typeof clocks.$inferSelect

type CoreEffectError =
  | 'clock_not_open'
  | 'clock_not_bound'
  | 'no_parent'
  | 'adjustment_refused'
  | 'hold_exists'
  | 'hold_not_active'
  | 'approval_fees_paid'
  | 'no_target'
  | 'open_challenge'
  | 'parent_move_failed'
  | 'no_members'
  | 'no_party'

export type EffectError = AnyOf<[CoreEffectError, VocabularyEffectError]>

export interface EffectContext {
  case: CaseRef
  transitionId: string
  outcome: string | null
  recordedAt: Date
  fromCategory: StateCategory
  toCategory: StateCategory
  effectiveOn: CivilDate
  recordedBy: AnyActor
  payload: Readonly<Record<string, unknown>>
  decidedBy: DeciderRef
  parent: CaseRef | null
  viaLinkId?: string
  signal: AbortSignal
  lastEventSeq: number
  openClock(ruleKey: string): Promise<ClockRow | null>
  startClock(
    ruleKey: string,
    startedByEventSeq: number,
  ): Promise<'started' | 'already_running' | 'not_bound'>
  emit(target: CaseRef, eventKey: string, decisionFacts?: DecisionFacts): Promise<void>
}

export interface EffectDef {
  paramsSchema: z.ZodType
  apply(tx: Tx, ctx: EffectContext, params: EffectSpec): Promise<Result<void, EffectError>>
}
