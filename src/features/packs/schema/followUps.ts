import { z } from 'zod'

export const LAND_USE_RESTRICTIONS = ['on_approval', 'on_conditions'] as const
export type LandUseRestriction = (typeof LAND_USE_RESTRICTIONS)[number]

export const RecurrenceSchema = z.object({
  every: z.object({ unit: z.literal('months'), value: z.number().int().positive() }),
})
export type Recurrence = z.infer<typeof RecurrenceSchema>

export const RestrictionFeeSchema = z.object({
  filingFeeCode: z.string().min(1),
  completionFeeCode: z.string().min(1),
  completionMaxCents: z.number().int().nonnegative(),
  citation: z.object({ label: z.string().min(1), url: z.string().url() }),
})
export type RestrictionFee = z.infer<typeof RestrictionFeeSchema>
