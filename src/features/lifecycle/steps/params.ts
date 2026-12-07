import { z } from 'zod'
import { FormFieldSchema } from '@/features/forms/formSchema'
import { OnlyWhenSchema } from '@/features/packs/schema/factConditions'
import { SETTING_KINDS } from '@/features/packs/schema/vesting'

export const STEP_TYPE_KEYS = [
  'staff_action',
  'completeness',
  'body_vote',
  'hearing',
  'notice',
  'transmittal',
  'letter',
  'service',
  'payment',
  'court_ruling',
  'review_request',
  'inspection_result',
  'record_lapse',
  'elect_version',
  'party_binding',
] as const

export type StepTypeKey = (typeof STEP_TYPE_KEYS)[number]

export const OUTCOME_KEY = /^[a-z][a-z0-9_]*$/

const OutcomeList = z
  .array(z.string().regex(OUTCOME_KEY))
  .min(1)
  .refine((list) => new Set(list).size === list.length, { message: 'outcomes must be unique' })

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

const bare = <K extends StepTypeKey>(type: K) => z.strictObject({ type: z.literal(type) })

export const STEP_PARAMS: { [K in StepTypeKey]: z.ZodType } = {
  staff_action: z.strictObject({
    type: z.literal('staff_action'),
    outcomes: OutcomeList.optional(),
    extraFields: z.array(FormFieldSchema).optional(),
  }),
  completeness: bare('completeness'),
  body_vote: z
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
        message:
          'An uncounted vote takes no body size, denominator, floor, thresholds or override.',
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
    }),
  hearing: bare('hearing'),
  notice: bare('notice'),
  transmittal: bare('transmittal'),
  letter: bare('letter'),
  service: z.strictObject({
    type: z.literal('service'),
    methods: z.array(z.enum(['hand', 'mail', 'posting'])).min(1),
  }),
  payment: bare('payment'),
  court_ruling: z.strictObject({ type: z.literal('court_ruling'), outcomes: OutcomeList }),
  review_request: z.strictObject({
    type: z.literal('review_request'),
    clock: z.string().min(1).optional(),
    statuses: z
      .array(z.enum(['pending', 'certified', 'refused']))
      .min(1)
      .optional(),
  }),
  inspection_result: z.strictObject({
    type: z.literal('inspection_result'),
    outcomes: OutcomeList,
  }),
  record_lapse: z.strictObject({
    type: z.literal('record_lapse'),
    clocks: z.array(z.string().min(1)).min(1),
  }),
  elect_version: z.strictObject({
    type: z.literal('elect_version'),
    settings: z.array(z.enum(SETTING_KINDS)).min(1),
    reopenedBy: z.array(z.string().min(1)).min(1).optional(),
    recompute: z.array(z.literal('fee_schedule')).min(1).optional(),
  }),
  party_binding: z.strictObject({ type: z.literal('party_binding') }),
}

export type StepAction = { type: StepTypeKey } & Record<string, unknown>

const OUTCOME_STEPS: readonly StepTypeKey[] = [
  'staff_action',
  'body_vote',
  'court_ruling',
  'inspection_result',
]

export function stepOutcomes(action: StepAction): readonly string[] | null {
  if (!OUTCOME_STEPS.includes(action.type)) return null
  const { outcomes } = action
  return Array.isArray(outcomes) ? (outcomes as string[]) : null
}
