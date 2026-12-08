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
  'fees_barred',
  'enforcement_barred',
] as const
export type StatedConsequenceKind = (typeof STATED_CONSEQUENCE_KINDS)[number]

const text = z.string().min(1)

export const ConsequenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(STATED_CONSEQUENCE_KINDS), text }),
  z.object({ kind: z.literal('lifecycle_outcome'), text }),
])
export type ClockConsequence = z.infer<typeof ConsequenceSchema>
