import { z } from 'zod'
import { FormFieldSchema } from '@/features/forms/formSchema'
import { type OnlyWhen, OnlyWhenSchema } from '@/features/packs/schema/factConditions'
import { OUTCOME_KEY, OutcomeList } from './outcomeList'
import type { StepAction } from './params'

export const NO_MAJORITY_OUTCOME = 'no_majority'

const VotesRuleSchema = z.union([
  z.enum([
    'majority_of_those_voting',
    'majority_of_entire_body',
    'majority_plus_one_of_entire_body',
    'unanimous_of_present',
  ]),
  z.strictObject({
    fraction: z
      .tuple([z.number().int().min(1), z.number().int().min(1)])
      .refine(([n, d]) => n <= d, { message: 'A fraction of the body is at most the whole body.' }),
  }),
  z.strictObject({ count: z.number().int().min(1) }),
  z.strictObject({
    bySize: z
      .array(z.strictObject({ size: z.number().int().min(1), votes: z.number().int().min(1) }))
      .min(1),
  }),
])

export type VotesRule = z.infer<typeof VotesRuleSchema>

const SEATED_RULES: readonly unknown[] = ['majority_plus_one_of_entire_body']

function needsBodySize(votes: VotesRule, denominator: string | undefined): boolean {
  if (votes === 'majority_of_entire_body') return denominator !== 'present'
  if (typeof votes === 'string') return SEATED_RULES.includes(votes)
  return !('count' in votes)
}

const ThresholdSchema = z.strictObject({
  when: OnlyWhenSchema.optional(),
  override: z.boolean().optional(),
  basis: z.array(z.string().min(1)).min(1).optional(),
  outcomes: z.array(z.string().regex(OUTCOME_KEY)).min(1).optional(),
  votes: VotesRuleSchema,
  requires: z.array(z.string().min(1)).optional(),
  forbidsBasis: z.array(z.string().min(1)).optional(),
})

const OutcomeRuleSchema = z
  .strictObject({
    outcomes: z.array(z.string().regex(OUTCOME_KEY)).min(1),
    when: OnlyWhenSchema,
    requires: z.array(z.string().min(1)).min(1).optional(),
    blocked: z.literal(true).optional(),
  })
  .refine((rule) => (rule.requires === undefined) !== (rule.blocked === undefined), {
    message: 'An outcome rule either requires fields or blocks the outcome.',
  })

const BasisSchema = z.strictObject({
  choices: z.array(z.strictObject({ value: z.string().min(1), label: z.string().min(1) })).min(1),
  heldHearingChoice: z.string().min(1).optional(),
  recommendationChoice: z.string().min(1).optional(),
})

export const BODY_VOTE_PARAMS = z
  .strictObject({
    type: z.literal('body_vote'),
    outcomes: OutcomeList,
    findings: z.literal(true).optional(),
    conditions: z.literal(true).optional(),
    venue: z.literal('held_hearing').optional(),
    extraFields: z.array(FormFieldSchema).optional(),
    requiredFields: z
      .array(
        z.strictObject({
          outcomes: z.array(z.string().regex(OUTCOME_KEY)).min(1),
          fields: z.array(z.string().min(1)).min(1),
        }),
      )
      .optional(),
    bodySize: z.literal(true).optional(),
    denominator: z.enum(['seats', 'present', 'eligible']).optional(),
    floor: z.number().int().min(1).optional(),
    uncounted: z.literal(true).optional(),
    defeatedMotionOutcomes: z.array(z.string().regex(OUTCOME_KEY)).min(1).optional(),
    basis: BasisSchema.optional(),
    overrideAgainst: z.array(z.string().min(1)).min(1).optional(),
    thresholds: z.array(ThresholdSchema).optional(),
    noMajority: z.literal(true).optional(),
    outcomeRules: z.array(OutcomeRuleSchema).min(1).optional(),
    excludeSeats: z
      .array(z.strictObject({ seatClass: z.string().min(1), when: OnlyWhenSchema.optional() }))
      .min(1)
      .optional(),
    extraterritorialVotes: z.strictObject({ when: OnlyWhenSchema }).optional(),
    conditionsFrom: z.strictObject({ link: z.string().min(1) }).optional(),
    outcomeFrom: z
      .strictObject({
        link: z.string().min(1),
        map: z.record(z.string().min(1), z.string().regex(OUTCOME_KEY)),
      })
      .optional(),
  })
  .refine(
    (params) =>
      params.uncounted !== true ||
      (params.bodySize === undefined &&
        params.denominator === undefined &&
        params.floor === undefined &&
        params.thresholds === undefined &&
        params.overrideAgainst === undefined),
    {
      message: 'An uncounted vote takes no body size, denominator, floor, thresholds or override.',
    },
  )
  .refine(
    (params) =>
      params.defeatedMotionOutcomes === undefined ||
      (params.uncounted !== true &&
        params.defeatedMotionOutcomes.every((o) => params.outcomes.includes(o))),
    {
      message: 'A defeated motion records one of the vote outcomes, and only on a counted vote.',
      path: ['defeatedMotionOutcomes'],
    },
  )
  .refine((params) => params.denominator !== 'eligible' || params.bodySize === true, {
    message: 'An eligible-voter denominator needs the body size.',
    path: ['denominator'],
  })
  .refine(
    (params) =>
      params.bodySize === true ||
      !(params.thresholds ?? []).some((t) => needsBodySize(t.votes, params.denominator)),
    {
      message: 'A threshold counted over the body needs the body size.',
      path: ['thresholds'],
    },
  )
  .refine(
    (params) =>
      params.uncounted !== true ||
      (params.excludeSeats === undefined && params.extraterritorialVotes === undefined),
    {
      message: 'An uncounted vote has no member votes to exclude.',
      path: ['excludeSeats'],
    },
  )
  .refine((params) => params.conditionsFrom === undefined || params.conditions === true, {
    message: 'Conditions taken from a linked case need the conditions field.',
    path: ['conditionsFrom'],
  })
  .refine(
    (params) =>
      params.outcomeFrom === undefined ||
      Object.values(params.outcomeFrom.map).every((o) => params.outcomes.includes(o)),
    {
      message: 'A directed outcome must be one of the vote outcomes.',
      path: ['outcomeFrom'],
    },
  )
  .refine(
    (params) =>
      !params.outcomes.includes(NO_MAJORITY_OUTCOME) &&
      (params.noMajority !== true || params.uncounted !== true),
    {
      message: 'No majority is offered by the noMajority param, and only on a counted vote.',
      path: ['noMajority'],
    },
  )

export const BODY_VOTE_PAYLOAD_KEYS: readonly string[] = [
  'outcome',
  'voted_on',
  'motion',
  'votes_for',
  'votes_against',
  'votes_abstain',
  'votes_recused',
  'findings',
  'conditions',
  'hearing_id',
  'meeting_id',
  'body_size',
  'basis',
  'legislative_hearing_id',
  'vote_override',
  'vote_tie_adoption',
  'vote_late',
]

export interface SeatExclusion {
  seatClass: string
  when?: OnlyWhen
}

export function takesMemberVotes(params: StepAction): boolean {
  return params.excludeSeats !== undefined || params.extraterritorialVotes !== undefined
}

export interface OutcomeRule {
  outcomes: string[]
  when: OnlyWhen
  requires?: string[]
  blocked?: true
}

export function bodyVoteOutcomes(params: StepAction): readonly string[] {
  const { outcomes } = params
  const listed = Array.isArray(outcomes) ? (outcomes as string[]) : []
  return params.noMajority === true ? [...listed, NO_MAJORITY_OUTCOME] : listed
}
