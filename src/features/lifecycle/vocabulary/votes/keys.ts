import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const WHOLE_BPS = 10_000
export const PROTEST_OUTCOMES = ['valid', 'insufficient'] as const

export const STEP_KEYS = ['protest_petition'] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {
  protest_petition: z.strictObject({
    type: z.literal('protest_petition'),
    measure: z.enum(['area', 'owners']),
    thresholdBps: z.number().int().min(1).max(WHOLE_BPS),
  }),
}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {
  protest_petition: ['filed_on', 'outcome', 'signers', 'document_id'],
}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {
  protest_petition: () => PROTEST_OUTCOMES,
}

export const EFFECT_KEYS = [] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {}
