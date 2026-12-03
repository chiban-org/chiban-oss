import { z } from 'zod'
import { CitationSchema } from './rules'

export const DETERMINATION_KEY_MAX_LENGTH = 100
const KEY_TOO_LONG = `determination and answer keys are at most ${DETERMINATION_KEY_MAX_LENGTH} characters`

export const DETERMINATION_DETAILS = [
  'reference',
  'reason',
  'reason_unless_suggested',
  'supplier',
] as const

export const DeterminationAnswerSchema = z.object({
  key: z
    .string()
    .max(DETERMINATION_KEY_MAX_LENGTH, KEY_TOO_LONG)
    .regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  recordedText: z.string().min(1),
  satisfies: z.boolean(),
  requires: z.enum(DETERMINATION_DETAILS).nullable(),
})
export type DeterminationAnswer = z.infer<typeof DeterminationAnswerSchema>

export const DeterminationSchema = z
  .object({
    key: z
      .string()
      .max(DETERMINATION_KEY_MAX_LENGTH, KEY_TOO_LONG)
      .regex(/^[a-z][a-z0-9]*\.[a-z0-9_]+$/),
    label: z.string().min(1),
    recordPrompt: z.string().min(1).nullable(),
    recordedMessage: z.string().min(1),
    missingText: z.string().min(1),
    activityPhrase: z.string().min(1),
    citation: CitationSchema,
    answers: z.array(DeterminationAnswerSchema).min(2),
  })
  .refine((d) => new Set(d.answers.map((a) => a.key)).size === d.answers.length, {
    message: 'determination answers must have unique keys',
    path: ['answers'],
  })
  .refine((d) => d.answers.some((a) => a.satisfies), {
    message: 'a determination needs at least one answer that satisfies it',
    path: ['answers'],
  })
export type Determination = z.infer<typeof DeterminationSchema>

export const AGENCY_SCOPES = ['regional', 'local'] as const
export type AgencyScope = (typeof AGENCY_SCOPES)[number]

export const AgencyRecipientSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string().min(1),
  shortLabel: z.string().min(1),
  scope: z.enum(AGENCY_SCOPES).optional(),
})
export type AgencyRecipient = z.infer<typeof AgencyRecipientSchema>
