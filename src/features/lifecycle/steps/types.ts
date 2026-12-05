import type { z } from 'zod'
import type { Capability } from '@/constants/capabilities'
import type { FormField } from '@/features/forms/formSchema'
import type { StepAction } from './params'

export interface StepRefs {
  documentIds: string[]
  hearingIds: string[]
  noticeSetIds: string[]
}

export interface StepTypeDef {
  paramsSchema: z.ZodType
  payloadSchema(params: StepAction): z.ZodType
  outcomes(params: StepAction): readonly string[] | null
  capability: Capability
  fields(params: StepAction): FormField[]
  dateKey: string
  refs(payload: Record<string, unknown>): StepRefs
  publicMayRecord?(payload: Record<string, unknown>): boolean
}
