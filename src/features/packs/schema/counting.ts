import { z } from 'zod'

export const RollForwardScopeSchema = z.enum(['none', 'after_filing_windows', 'every_after_period'])
export type RollForwardScope = z.infer<typeof RollForwardScopeSchema>

export const BeforeDirectionMoveSchema = z.enum(['stay', 'earlier', 'later'])
export type BeforeDirectionMove = z.infer<typeof BeforeDirectionMoveSchema>

export type HolidayStatus = 'closed_by_law' | 'office_may_close' | 'legal_holiday'

export const OfficeClosureIntermediateSchema = z.enum(['skip', 'count'])
export type OfficeClosureIntermediate = z.infer<typeof OfficeClosureIntermediateSchema>

const CitedSchema = z.object({ citation: z.string() })

export const CountingPolicySchema = z.object({
  dayCounting: CitedSchema,
  businessDays: CitedSchema,
  rollForward: z.object({ scope: RollForwardScopeSchema, citation: z.string() }),
  beforeDirection: z.discriminatedUnion('move', [
    z.object({ move: z.enum(['stay', 'earlier']), citation: z.string() }),
    z.object({
      move: z.literal('later'),
      citation: z.string(),
      recommendEarlier: z.literal(true).optional(),
    }),
  ]),
  shortPeriod: z.object({
    underDays: z.number().int().positive().nullable(),
    citation: z.string(),
  }),
  officeClosures: z
    .object({ intermediate: OfficeClosureIntermediateSchema, citation: z.string() })
    .optional(),
})
export type CountingPolicy = z.infer<typeof CountingPolicySchema>
