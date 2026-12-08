import type { z } from 'zod'
import type { Capability } from '@/constants/capabilities'
import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { FormField } from '@/features/forms/formSchema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import type { StepAction } from './params'

export interface StepRefs {
  documentIds: string[]
  hearingIds: string[]
  noticeSetIds: string[]
  legislativeHearingIds: string[]
}

export interface StepTypeDef {
  paramsSchema: z.ZodType
  payloadSchema(params: StepAction): z.ZodType
  outcomes(params: StepAction): readonly string[] | null
  capability: Capability
  fields(params: StepAction): FormField[]
  dateKey: string
  unorderedAfter?: readonly string[]
  refs(payload: Record<string, unknown>): StepRefs
  publicMayRecord?(payload: Record<string, unknown>): boolean
  derive?(tx: Tx, ctx: StepCtx, payload: Record<string, unknown>): Promise<Record<string, unknown>>
  problem?(tx: Tx, ctx: StepCtx, payload: Record<string, unknown>): Promise<string | null>
  afterWrite?(tx: Tx, ctx: WriteCtx, payload: Record<string, unknown>): Promise<void>
}

export interface StepCtx {
  case: CaseRef
  transition: LifecycleTransition
  effectiveOn: CivilDate
  signal: AbortSignal
  now: Date
  decidedBy?: DeciderRef
}

export interface WriteCtx extends StepCtx {
  recordedBy: AnyActor
}
