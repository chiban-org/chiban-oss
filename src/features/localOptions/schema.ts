import { z } from 'zod'

export const LocalOptionsBodySchema = z.object({
  key: z.literal('default'),
  values: z.record(z.string(), z.union([z.boolean(), z.string().min(1), z.null()])),
  facts: z.record(z.string(), z.number().int().min(0).max(10_000_000).nullable()),
})

export type LocalOptionsBody = z.infer<typeof LocalOptionsBodySchema>
