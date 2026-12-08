import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const STEP_KEYS = [] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = ['release_reached_holds'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  release_reached_holds: z.strictObject({
    type: z.literal('release_reached_holds'),
    holdKind: z.string().min(1),
  }),
}
