import { z } from 'zod'
import { FormFieldSchema } from '@/features/forms/formSchema'
import { OnlyWhenSchema } from '@/features/packs/schema/factConditions'
import { OUTCOME_KEY, OutcomeList } from './outcomeList'
import type { StepAction } from './params'

const VotesRuleSchema = z.enum(['majority_of_those_voting', 'majority_of_entire_body'])

const ThresholdSchema = z.strictObject({
  when: OnlyWhenSchema.optional(),
  override: z.boolean().optional(),
  basis: z.array(z.string().min(1)).min(1).optional(),
  outcomes: z.array(z.string().regex(OUTCOME_KEY)).min(1).optional(),
  votes: VotesRuleSchema,
  requires: z.array(z.string().min(1)).optional(),
  forbidsBasis: z.array(z.string().min(1)).optional(),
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

export function bodyVoteOutcomes(params: StepAction): readonly string[] {
  const { outcomes } = params
  return Array.isArray(outcomes) ? (outcomes as string[]) : []
}
