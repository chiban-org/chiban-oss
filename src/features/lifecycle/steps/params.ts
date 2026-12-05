import { z } from 'zod'

export const STEP_TYPE_KEYS = [
  'staff_action',
  'completeness',
  'body_vote',
  'hearing',
  'notice',
  'transmittal',
  'service',
  'payment',
  'court_ruling',
  'review_request',
  'inspection_result',
] as const

export type StepTypeKey = (typeof STEP_TYPE_KEYS)[number]

export const OUTCOME_KEY = /^[a-z][a-z0-9_]*$/

const OutcomeList = z
  .array(z.string().regex(OUTCOME_KEY))
  .min(1)
  .refine((list) => new Set(list).size === list.length, { message: 'outcomes must be unique' })

const bare = <K extends StepTypeKey>(type: K) => z.strictObject({ type: z.literal(type) })

export const STEP_PARAMS: { [K in StepTypeKey]: z.ZodType } = {
  staff_action: z.strictObject({
    type: z.literal('staff_action'),
    outcomes: OutcomeList.optional(),
  }),
  completeness: bare('completeness'),
  body_vote: z.strictObject({
    type: z.literal('body_vote'),
    outcomes: OutcomeList,
    findings: z.literal(true).optional(),
    conditions: z.literal(true).optional(),
  }),
  hearing: bare('hearing'),
  notice: bare('notice'),
  transmittal: bare('transmittal'),
  service: z.strictObject({
    type: z.literal('service'),
    methods: z.array(z.enum(['hand', 'mail', 'posting'])).min(1),
  }),
  payment: bare('payment'),
  court_ruling: z.strictObject({ type: z.literal('court_ruling'), outcomes: OutcomeList }),
  review_request: z.strictObject({
    type: z.literal('review_request'),
    clock: z.string().min(1).optional(),
  }),
  inspection_result: z.strictObject({
    type: z.literal('inspection_result'),
    outcomes: OutcomeList,
  }),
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
