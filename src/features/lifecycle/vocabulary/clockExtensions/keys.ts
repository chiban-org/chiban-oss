import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const STEP_KEYS = [] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = ['extend_clock', 'extend_clocks'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]

const extensionDays = {
  kind: z.string().min(1),
  days: z.number().int().min(1).max(365).optional(),
  daysField: z.string().min(1).optional(),
}

export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  extend_clock: z.strictObject({
    type: z.literal('extend_clock'),
    clock: z.string().min(1),
    ...extensionDays,
  }),
  extend_clocks: z.strictObject({
    type: z.literal('extend_clocks'),
    clocks: z.array(z.string().min(1)).min(1),
    ...extensionDays,
    capFractionOf: z
      .strictObject({
        clock: z.string().min(1),
        numerator: z.number().int().positive(),
        denominator: z.number().int().positive(),
      })
      .optional(),
  }),
}
