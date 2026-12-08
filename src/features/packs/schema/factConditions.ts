import { z } from 'zod'
import { BoardKindSchema } from './boards'
import { STATE_CATEGORIES, type StateCategory } from './stateCategories'
import { VOCABULARY_FACTS, VOCABULARY_LENGTHS, type VocabularyFact } from './vocabulary'
import { provideConditionSchemas } from './vocabulary/conditionRef'
import type { AnyOf } from './vocabulary/types'

export const DECISION_OUTCOMES = [
  'approved',
  'approved_with_conditions',
  'denied',
  'rehearing_granted',
  'rehearing_denied',
] as const
export const DecisionOutcomeSchema = z.enum(DECISION_OUTCOMES)
export type DecisionOutcome = z.infer<typeof DecisionOutcomeSchema>

const LegacyFactConditionSchema = z.union([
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
export type LegacyFactCondition = z.infer<typeof LegacyFactConditionSchema>

export const RUNNER_FACTS = [
  'event',
  'clock',
  'eventDate',
  'switch',
  'linked',
  'hold',
  'clockDeadline',
  'clocksOpen',
  'bound',
  'slot',
  'parcelArea',
  'vesting',
  'ordered',
  'category',
] as const

export const LINK_MATCH_SHAPES = [
  'child',
  'prerequisite',
  'project',
  'town',
  'vests',
  'heard_as',
] as const

export interface LinkedMatch {
  direction?: 'incoming' | 'outgoing'
  open?: boolean
  targetsTransition?: string[]
  inCategory?: StateCategory[]
  inState?: string[]
  event?: string
  qualifies?: OnlyWhen
  shape?: (typeof LINK_MATCH_SHAPES)[number]
}

export const LinkedMatchSchema: z.ZodType<LinkedMatch> = z.object({
  direction: z.enum(['incoming', 'outgoing']).optional(),
  open: z.boolean().optional(),
  targetsTransition: z.array(z.string().min(1)).min(1).optional(),
  inCategory: z.array(z.enum(STATE_CATEGORIES)).min(1).optional(),
  inState: z.array(z.string().min(1)).min(1).optional(),
  event: z.string().min(1).optional(),
  qualifies: z.lazy(() => OnlyWhenSchema).optional(),
  shape: z.enum(LINK_MATCH_SHAPES).optional(),
})

type CoreFactCondition =
  | LegacyFactCondition
  | { fact: 'event'; event: string; occurred: boolean }
  | { fact: 'clock'; clock: string; status: 'running' | 'met' | 'elapsed' }
  | { fact: 'eventDate'; event: string; onOrBefore: { daysBeforeTransition: number } }
  | { fact: 'switch'; key: string; is: boolean }
  | { fact: 'atLeast'; n: number; of: FactCondition[] }
  | {
      fact: 'linked'
      link: string
      quantifier: 'any' | 'all' | 'none' | 'count'
      match: LinkedMatch
      count?: { gte?: number; lte?: number }
    }
  | { fact: 'hold'; kind: string; active: boolean }
  | { fact: 'clockDeadline'; clock: string; passed: boolean }
  | { fact: 'clocksOpen'; is: boolean }
  | { fact: 'bound'; rule: string }
  | {
      fact: 'slot'
      slot: string
      boundBy?: 'town' | 'party_election' | 'agreement'
      boardType?: string
      legalEffect?: string
    }
  | { fact: 'parcelArea'; in: string[] }
  | { fact: 'vesting'; kind: string; status: 'holds' | 'ended' | 'none' }
  | { fact: 'ordered'; slot: string }
  | { fact: 'category'; in: StateCategory[] }

export type FactCondition = AnyOf<[CoreFactCondition, VocabularyFact]>

export const FactConditionSchema: z.ZodType<FactCondition> = z.union([
  LegacyFactConditionSchema,
  z.object({ fact: z.literal('event'), event: z.string().min(1), occurred: z.boolean() }),
  z.object({
    fact: z.literal('clock'),
    clock: z.string().min(1),
    status: z.enum(['running', 'met', 'elapsed']),
  }),
  z.object({
    fact: z.literal('eventDate'),
    event: z.string().min(1),
    onOrBefore: z.object({ daysBeforeTransition: z.number().int().min(0) }),
  }),
  z.object({ fact: z.literal('switch'), key: z.string().min(1), is: z.boolean() }),
  z.object({
    fact: z.literal('linked'),
    link: z.string().min(1),
    quantifier: z.enum(['any', 'all', 'none', 'count']),
    match: LinkedMatchSchema,
    count: z
      .object({ gte: z.number().int().min(0).optional(), lte: z.number().int().min(0).optional() })
      .optional(),
  }),
  z.object({ fact: z.literal('hold'), kind: z.string().min(1), active: z.boolean() }),
  z.object({ fact: z.literal('clockDeadline'), clock: z.string().min(1), passed: z.boolean() }),
  z.object({ fact: z.literal('clocksOpen'), is: z.boolean() }),
  z.object({ fact: z.literal('bound'), rule: z.string().min(1) }),
  z.object({
    fact: z.literal('slot'),
    slot: z.string().min(1),
    boundBy: z.enum(['town', 'party_election', 'agreement']).optional(),
    boardType: z.string().min(1).optional(),
    legalEffect: z.string().min(1).optional(),
  }),
  z.object({ fact: z.literal('parcelArea'), in: z.array(z.string().min(1)).min(1) }),
  z.object({
    fact: z.literal('vesting'),
    kind: z.string().min(1),
    status: z.enum(['holds', 'ended', 'none']),
  }),
  z.object({ fact: z.literal('ordered'), slot: z.string().min(1) }),
  z.object({ fact: z.literal('category'), in: z.array(z.enum(STATE_CATEGORIES)).min(1) }),
  z
    .object({
      fact: z.literal('atLeast'),
      n: z.number().int().positive(),
      of: z.array(z.lazy(() => FactConditionSchema)).min(1),
    })
    .refine((c) => c.n <= c.of.length, { message: 'atLeast asks for more than it lists' }),
  ...VOCABULARY_FACTS,
])

export const OnlyWhenSchema = z.union([FactConditionSchema, z.array(FactConditionSchema).min(1)])
export type OnlyWhen = z.infer<typeof OnlyWhenSchema>

provideConditionSchemas({ condition: FactConditionSchema, onlyWhen: OnlyWhenSchema })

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
    unit: z.literal('none'),
    townTarget: z
      .object({ setting: z.string().min(1), unit: z.enum(['days', 'business_days']) })
      .optional(),
  }),
  z.object({
    unit: z.literal('days'),
    cases: z.array(z.object({ when: FactConditionSchema, value: z.number().int().positive() })),
    otherwise: z.number().int().positive(),
  }),
  z.object({
    unit: z.enum(['days', 'months']),
    fromSetting: z.string().min(1),
    scope: z.literal('application_type').optional(),
  }),
  ...VOCABULARY_LENGTHS,
])
export type ClockLength = z.infer<typeof LengthSchema>

export function flattenConditions(onlyWhen: OnlyWhen | undefined): readonly FactCondition[] {
  if (onlyWhen === undefined) return []
  const top = Array.isArray(onlyWhen) ? onlyWhen : [onlyWhen]
  return top.flatMap((c) => [c, ...(c.fact === 'atLeast' ? flattenConditions(c.of) : [])])
}
