import { z } from 'zod'

export const LAND_USE_RESTRICTIONS = ['on_approval', 'on_conditions'] as const
export type LandUseRestriction = (typeof LAND_USE_RESTRICTIONS)[number]

export const RecurrenceSchema = z.object({
  every: z.object({ unit: z.literal('months'), value: z.number().int().positive() }),
})
export type Recurrence = z.infer<typeof RecurrenceSchema>

export interface RestrictionFee {
  filingFeeCode: string
  completionFeeCode: string
  completionMaxCents: number
  citation: { label: string; url: string }
}
