import { z } from 'zod'

export const RtkExemptionSchema = z.object({
  key: z.string().min(1),
  paragraph: z.string().min(1),
  label: z.string().min(1),
  citation: z.object({ label: z.string().min(1), url: z.string().url() }),
})
export type RtkExemption = z.infer<typeof RtkExemptionSchema>

export const OTHER_LAW_EXEMPTION_KEY = 'other_law'
