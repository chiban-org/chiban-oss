import { z } from 'zod'
import { BoardKindSchema } from './boards'

export const DECISION_OUTCOMES = [
  'approved',
  'approved_with_conditions',
  'denied',
  'rehearing_granted',
  'rehearing_denied',
] as const
export const DecisionOutcomeSchema = z.enum(DECISION_OUTCOMES)
export type DecisionOutcome = z.infer<typeof DecisionOutcomeSchema>

export const FactConditionSchema = z.union([
  z.object({
    fact: z.literal('classification'),
    in: z.array(z.enum(['residential', 'nonresidential'])).min(1),
  }),
  z.object({ fact: z.literal('dwellingUnits'), gt: z.number() }),
  z.object({ fact: z.literal('determination'), key: z.string().min(1), is: z.boolean() }),
  z.object({ fact: z.literal('decisionFiledLate'), is: z.literal(true) }),
  z.object({ fact: z.literal('outcome'), in: z.array(DecisionOutcomeSchema).min(1) }),
  z.object({ fact: z.literal('significantDecision'), is: z.boolean() }),
  z.object({ fact: z.literal('finalReviewBoard'), in: z.array(BoardKindSchema).min(1) }),
  z.object({ fact: z.literal('restrictionImposed'), is: z.boolean() }),
  z
    .object({
      fact: z.literal('localOption'),
      option: z.string().min(1),
      is: z.union([z.string().min(1), z.boolean()]).optional(),
      in: z.array(z.string().min(1)).min(1).optional(),
    })
    .refine((c) => (c.is === undefined) !== (c.in === undefined), {
      message: 'localOption needs exactly one of is and in',
    }),
])
export type FactCondition = z.infer<typeof FactConditionSchema>

export const OnlyWhenSchema = z.union([FactConditionSchema, z.array(FactConditionSchema).min(1)])
export type OnlyWhen = z.infer<typeof OnlyWhenSchema>

export const LengthSchema = z.union([
  z.object({
    unit: z.literal('days'),
    value: z.number().int().positive(),
    earlierOfNextRegularMeeting: z.object({
      boardKind: BoardKindSchema,
      noticeRuleKey: z.string().min(1),
    }),
  }),
  z.object({
    unit: z.enum(['days', 'months', 'business_days']),
    value: z.number().int().positive(),
  }),
  z.object({ unit: z.literal('stated_date') }),
  z.object({
    unit: z.literal('days'),
    cases: z.array(z.object({ when: FactConditionSchema, value: z.number().int().positive() })),
    otherwise: z.number().int().positive(),
  }),
  z.object({ unit: z.enum(['days', 'months']), fromSetting: z.string().min(1) }),
])
export type ClockLength = z.infer<typeof LengthSchema>
