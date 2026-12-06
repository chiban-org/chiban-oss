import type { z } from 'zod'
import type { Tx } from '@/db/client'
import type { clocks } from '@/db/schema/clocks'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'
import type { EffectSpec } from './params'

export type ClockRow = typeof clocks.$inferSelect

export type EffectError =
  | 'clock_not_open'
  | 'clock_not_bound'
  | 'no_parent'
  | 'adjustment_refused'
  | 'hold_exists'
  | 'hold_not_active'

export interface EffectContext {
  case: CaseRef
  transitionId: string
  outcome: string | null
  effectiveOn: CivilDate
  recordedBy: AnyActor
  parent: CaseRef | null
  signal: AbortSignal
  lastEventSeq: number
  openClock(ruleKey: string): Promise<ClockRow | null>
  startClock(
    ruleKey: string,
    startedByEventSeq: number,
  ): Promise<'started' | 'already_running' | 'not_bound'>
  emit(target: CaseRef, eventKey: string): Promise<void>
}

export interface EffectDef {
  paramsSchema: z.ZodType
  apply(tx: Tx, ctx: EffectContext, params: EffectSpec): Promise<Result<void, EffectError>>
}
