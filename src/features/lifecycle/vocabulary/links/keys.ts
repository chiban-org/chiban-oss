import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const STEP_KEYS = [] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = ['decide_parent'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  decide_parent: z.strictObject({
    type: z.literal('decide_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
    outcome: z.string().min(1).optional(),
  }),
}
