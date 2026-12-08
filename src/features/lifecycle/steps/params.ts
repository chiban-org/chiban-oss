import { z } from 'zod'
import { FormFieldSchema } from '@/features/forms/formSchema'
import {
  VOCABULARY_STEP_KEYS,
  VOCABULARY_STEP_OUTCOMES,
  VOCABULARY_STEP_PARAMS,
} from '@/features/lifecycle/vocabulary/keys'
import { SETTING_KINDS } from '@/features/packs/schema/vesting'
import { BODY_VOTE_PARAMS, bodyVoteOutcomes } from './bodyVoteParams'
import { HEARING_PARAMS } from './hearingStep'
import { NOTICE_PARAMS } from './noticeStep'
import { OutcomeList } from './outcomeList'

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
  ...VOCABULARY_STEP_KEYS,
] as const

export type StepTypeKey = (typeof STEP_TYPE_KEYS)[number]

const bare = <K extends StepTypeKey>(type: K) => z.strictObject({ type: z.literal(type) })

export const STEP_PARAMS: { [K in StepTypeKey]: z.ZodType } = {
  staff_action: z.strictObject({
    type: z.literal('staff_action'),
    outcomes: OutcomeList.optional(),
    extraFields: z.array(FormFieldSchema).optional(),
  }),
  completeness: bare('completeness'),
  body_vote: BODY_VOTE_PARAMS,
  hearing: HEARING_PARAMS,
  notice: NOTICE_PARAMS,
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
    recompute: z
      .array(z.enum(['fee_schedule', 'clock_lengths']))
      .min(1)
      .optional(),
  }),
  party_binding: z.strictObject({ type: z.literal('party_binding') }),
  ...VOCABULARY_STEP_PARAMS,
}

export type StepAction = { type: StepTypeKey } & Record<string, unknown>

const OUTCOME_STEPS: readonly StepTypeKey[] = [
  'staff_action',
  'body_vote',
  'court_ruling',
  'inspection_result',
]

function vocabularyOutcomes(action: StepAction): readonly string[] | null {
  const own = VOCABULARY_STEP_OUTCOMES.get(action.type)
  if (own !== undefined) return own(action)
  const { outcomes } = action
  return Array.isArray(outcomes) ? (outcomes as string[]) : null
}

export function stepOutcomes(action: StepAction): readonly string[] | null {
  if ((VOCABULARY_STEP_KEYS as readonly string[]).includes(action.type)) {
    return vocabularyOutcomes(action)
  }
  if (!OUTCOME_STEPS.includes(action.type)) return null
  if (action.type === 'body_vote') return bodyVoteOutcomes(action)
  const { outcomes } = action
  return Array.isArray(outcomes) ? (outcomes as string[]) : null
}
