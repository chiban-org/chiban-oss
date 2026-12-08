import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const STEP_KEYS = [] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = ['reduce_fine', 'record_instrument'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  reduce_fine: z.strictObject({ type: z.literal('reduce_fine'), toField: z.string().min(1) }),
  record_instrument: z.strictObject({
    type: z.literal('record_instrument'),
    instrumentKind: z.string().min(1),
    lifecycle: z.string().min(1),
    link: z.string().min(1),
    amount: z.union([z.literal('fine_due'), z.strictObject({ field: z.string().min(1) })]),
  }),
}
