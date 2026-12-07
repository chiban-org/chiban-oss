import { z } from 'zod'
import { civilDateSchema } from '@/features/packs/schema/rules'

export const AuthorityBindingSchema = z.object({
  slot: z.string().min(1),
  area: z.string().min(1).nullable(),
  boardId: z.uuid(),
  legalEffect: z.string().min(1).nullable(),
  bylaw: z.object({ title: z.string(), adoptedOn: civilDateSchema }),
})
export type AuthorityBinding = z.infer<typeof AuthorityBindingSchema>

export const AuthoritySlotsBodySchema = z.object({
  key: z.literal('default'),
  bindings: z.array(AuthorityBindingSchema),
})
export type AuthoritySlotsBody = z.infer<typeof AuthoritySlotsBodySchema>

export const OrderingConstraintSchema = z.object({
  slot: z.string().min(1),
  before: z.string().min(1),
  after: z.string().min(1),
})
export type OrderingConstraint = z.infer<typeof OrderingConstraintSchema>

export const OrderingSlotsBodySchema = z.object({
  key: z.literal('default'),
  constraints: z.array(OrderingConstraintSchema),
})
export type OrderingSlotsBody = z.infer<typeof OrderingSlotsBodySchema>

export const EMPTY_AUTHORITY_SLOTS: AuthoritySlotsBody = { key: 'default', bindings: [] }
export const EMPTY_ORDERING_SLOTS: OrderingSlotsBody = { key: 'default', constraints: [] }

export const AUTHORITY_PAGE = '/staff/settings/authority'
export const REVIEW_ORDER_PAGE = '/staff/settings/review-order'
