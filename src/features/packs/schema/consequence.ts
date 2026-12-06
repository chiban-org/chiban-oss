import { z } from 'zod'

export const STATED_CONSEQUENCE_KINDS = [
  'none_stated',
  'issuance_blocked',
  'lapse',
  'not_accepted_at_meeting',
  'notice_defective',
  'amendment_window_opens',
  'appeal_untimely',
  'enforcement_step_opens',
  'void_unless_recorded',
] as const
export type StatedConsequenceKind = (typeof STATED_CONSEQUENCE_KINDS)[number]

export const OPERATION_OF_LAW_TRIGGERS = ['automatic', 'on_request'] as const
export const OPERATION_OF_LAW_RESULTS = ['refused', 'approved', 'recommendation_final'] as const
export const OPERATION_OF_LAW_SATISFIERS = [
  'decision',
  'decision_notice',
  'legislative_review_request',
] as const

export type OperationOfLawTrigger = (typeof OPERATION_OF_LAW_TRIGGERS)[number]
export type OperationOfLawResult = (typeof OPERATION_OF_LAW_RESULTS)[number]

const text = z.string().min(1)

export const ConsequenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(STATED_CONSEQUENCE_KINDS), text }),
  z.object({ kind: z.literal('lifecycle_outcome'), text }),
  z.object({
    kind: z.literal('by_operation_of_law'),
    text,
    trigger: z.enum(OPERATION_OF_LAW_TRIGGERS),
    result: z.enum(OPERATION_OF_LAW_RESULTS),
    satisfiedBy: z.enum(OPERATION_OF_LAW_SATISFIERS),
    showsOutcomeAndAppeal: z.boolean(),
  }),
])
export type ClockConsequence = z.infer<typeof ConsequenceSchema>
export type OperationOfLawConsequence = Extract<ClockConsequence, { kind: 'by_operation_of_law' }>
