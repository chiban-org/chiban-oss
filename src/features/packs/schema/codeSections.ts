import { z } from 'zod'

export const StateCodeSectionSchema = z.object({
  code: z.enum(['IRC', 'IBC']),
  edition: z.string().min(1),
  editionKey: z.string().min(1),
  section: z.string().min(1),
  title: z.string().min(1),
  topic: z.string().min(1),
  sourceUrl: z.string().url(),
})
export type StateCodeSection = z.infer<typeof StateCodeSectionSchema>
