import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { AccrualSchema, PAYABLE_KINDS } from '@/features/packs/schema/vocabulary/refunds'

export const STEP_KEYS = [] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = ['refund_fee', 'town_owes', 'open_escrow', 'close_escrow'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  refund_fee: z.strictObject({ type: z.literal('refund_fee'), refund: z.string().min(1) }),
  town_owes: z.strictObject({
    type: z.literal('town_owes'),
    kind: z.enum(PAYABLE_KINDS),
    cents: z.number().int().positive().optional(),
    centsField: z.string().min(1).optional(),
    accrual: AccrualSchema.optional(),
  }),
  open_escrow: z.strictObject({
    type: z.literal('open_escrow'),
    kind: z.string().min(1),
    initialCentsField: z.string().min(1),
  }),
  close_escrow: z.strictObject({ type: z.literal('close_escrow'), kind: z.string().min(1) }),
}
