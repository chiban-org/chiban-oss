import { z } from 'zod'

export const RecurrenceSchema = z.object({
  every: z.object({ unit: z.literal('months'), value: z.number().int().positive() }),
})
export type Recurrence = z.infer<typeof RecurrenceSchema>
