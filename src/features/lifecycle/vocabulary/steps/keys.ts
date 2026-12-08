import { z } from 'zod'
import { OutcomeList } from '@/features/lifecycle/steps/outcomeList'
import type { StepAction } from '@/features/lifecycle/steps/params'

const OptionList = z
  .array(z.strictObject({ key: z.string().min(1), label: z.string().min(1) }))
  .min(1)
  .refine((options) => new Set(options.map((o) => o.key)).size === options.length, {
    message: 'Offer option keys must be unique.',
  })

export const OFFER_OUTCOMES = ['accepted', 'rejected'] as const

export const STEP_KEYS = ['offer', 'offer_response', 'referral', 'referral_reply'] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {
  offer: z.strictObject({ type: z.literal('offer'), options: OptionList }),
  offer_response: z.strictObject({ type: z.literal('offer_response'), options: OptionList }),
  referral: z.strictObject({ type: z.literal('referral'), recipient: z.string().min(1) }),
  referral_reply: z.strictObject({
    type: z.literal('referral_reply'),
    outcomes: OutcomeList,
    conditions: z.literal(true).optional(),
  }),
}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {
  offer: ['offered_on', 'options', 'note', 'document_id'],
  offer_response: ['outcome', 'responded_on', 'accepted_option', 'note', 'document_id'],
  referral: ['sent_on', 'recipient_name', 'document_id'],
  referral_reply: ['outcome', 'received_on', 'conditions', 'document_id'],
}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {
  offer_response: () => OFFER_OUTCOMES,
}

export const EFFECT_KEYS = ['emit_if_covered'] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  emit_if_covered: z.strictObject({ type: z.literal('emit_if_covered') }),
}
