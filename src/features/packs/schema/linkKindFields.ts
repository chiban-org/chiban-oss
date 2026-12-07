import { z } from 'zod'
import { CaseKindSchema } from '@/features/lifecycle/caseRef'
import { OnlyWhenSchema } from './factConditions'
import { STATE_CATEGORIES } from './stateCategories'

export const LINK_SHAPES = [
  'child',
  'prerequisite',
  'project',
  'town',
  'vests',
  'heard_as',
] as const
export const LinkShapeSchema = z.enum(LINK_SHAPES)
export type LinkShape = z.infer<typeof LinkShapeSchema>

const FILED_ANCHOR = z.enum(['source_event', 'link'])

export const MemberFilterSchema = z.object({
  caseKinds: z.array(CaseKindSchema).min(1),
  classifications: z.array(z.string().min(1)).min(1).optional(),
  inCategory: z.array(z.enum(STATE_CATEGORIES)).min(1).optional(),
  filed: z.object({ before: FILED_ANCHOR.optional(), after: FILED_ANCHOR.optional() }).optional(),
  clockRunning: z.array(z.string().min(1)).min(1).optional(),
  qualifies: OnlyWhenSchema.optional(),
})
export type MemberFilter = z.infer<typeof MemberFilterSchema>

export const LinkKindPhaseFourFields = {
  shape: LinkShapeSchema.optional(),
  unmetText: z.string().min(1).optional(),
  delivers: z
    .object({ events: z.array(z.string().min(1)).min(1), to: MemberFilterSchema })
    .optional(),
  holdsReach: z
    .array(z.object({ holdKind: z.string().min(1), to: MemberFilterSchema }))
    .min(1)
    .optional(),
}

export function shapeOf(kind: { shape?: LinkShape }): LinkShape {
  return kind.shape ?? 'child'
}
