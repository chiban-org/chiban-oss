import { z } from 'zod'
import { CitationSchema } from './rules'

export const SLOT_BINDERS = ['town', 'party_election', 'agreement'] as const
export type SlotBinder = (typeof SLOT_BINDERS)[number]

export const AuthoritySlotSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  citation: CitationSchema,
  boardTypes: z.array(z.string().min(1)),
  boundBy: z.enum(SLOT_BINDERS),
  legalEffects: z
    .array(z.object({ key: z.string().min(1), label: z.string().min(1) }))
    .min(1)
    .optional(),
  perArea: z.literal(true).optional(),
  actorFor: z.enum(['third_party_reviewer', 'third_party_inspector']).optional(),
})
export type AuthoritySlot = z.infer<typeof AuthoritySlotSchema>

export const OrderingSlotSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  citation: CitationSchema,
  reviewKinds: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        lifecycle: z.string().min(1),
      }),
    )
    .min(1),
  linkKind: z.string().min(1),
})
export type OrderingSlot = z.infer<typeof OrderingSlotSchema>
