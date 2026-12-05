import { z } from 'zod'
import { EventKeySchema } from '@/features/packs/schema/startEvents'

export const EFFECT_KEYS = ['start_follow_up', 'adjust_clock', 'emit_on_parent'] as const

export type EffectKey = (typeof EFFECT_KEYS)[number]

export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  start_follow_up: z.strictObject({ type: z.literal('start_follow_up'), clock: z.string().min(1) }),
  adjust_clock: z.strictObject({
    type: z.literal('adjust_clock'),
    clock: z.string().min(1),
    kind: z.enum(['extension', 'tolling']),
    days: z.number().int().min(1).max(365),
    reason: z.string().min(1),
  }),
  emit_on_parent: z.strictObject({ type: z.literal('emit_on_parent'), event: EventKeySchema }),
}

export type EffectSpec = { type: EffectKey } & Record<string, unknown>
