import { z } from 'zod'
import type { StepAction } from '@/features/lifecycle/steps/params'

export const STEP_KEYS = ['comment_period', 'owner_consent', 'area_election'] as const
export type StepKey = (typeof STEP_KEYS)[number]
export const STEP_PARAMS: { [K in StepKey]: z.ZodType } = {
  comment_period: z.strictObject({ type: z.literal('comment_period') }),
  owner_consent: z.strictObject({ type: z.literal('owner_consent') }),
  area_election: z.strictObject({ type: z.literal('area_election') }),
}
export const STEP_PAYLOAD_KEYS: { [K in StepKey]: readonly string[] } = {
  comment_period: ['opened_on', 'closes_on', 'comments'],
  owner_consent: ['consented_on', 'parcel_id', 'owner_name', 'consented', 'document_id'],
  area_election: ['elected_on', 'area'],
}
export const STEP_OUTCOMES: { [K in StepKey]?: (params: StepAction) => readonly string[] } = {}

export const EFFECT_KEYS = [] as const
export type EffectKey = (typeof EFFECT_KEYS)[number]
export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {}
