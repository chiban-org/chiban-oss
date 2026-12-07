import { z } from 'zod'
import type { CaseKind } from '@/features/lifecycle/caseRef'
import { CitationSchema } from './rules'

export const AreaKindSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  citation: CitationSchema.optional(),
  caseKinds: z
    .array(z.custom<CaseKind>((value) => typeof value === 'string' && value.length > 0))
    .min(1),
  classifications: z.array(z.string().min(1)).min(1).optional(),
  slots: z.array(z.string().min(1)).min(1).optional(),
})
export type AreaKind = z.infer<typeof AreaKindSchema>
