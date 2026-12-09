import { z } from 'zod'
import { civilDateSchema } from './primitives'

export const SwitchableClockStatusSchema = z.enum(['running', 'overdue'])
export type SwitchableClockStatus = z.infer<typeof SwitchableClockStatusSchema>

export const ClockWindowSchema = z.object({
  startedOnOrAfter: civilDateSchema.optional(),
  startedOnOrBefore: civilDateSchema.optional(),
  statuses: z.array(SwitchableClockStatusSchema).optional(),
})
export type ClockWindow = z.infer<typeof ClockWindowSchema>

export const RuleTransitionDataSchema = z.object({
  id: z.string().min(1),
  ruleKey: z.string().min(1),
  fromVersion: z.number().int().positive(),
  toVersion: z.number().int().positive(),
  policy: z.enum(['keep_old', 'switch']),
  reason: z.string().min(1),
  onlyClocks: ClockWindowSchema.optional(),
})
export type RuleTransitionData = z.infer<typeof RuleTransitionDataSchema>
