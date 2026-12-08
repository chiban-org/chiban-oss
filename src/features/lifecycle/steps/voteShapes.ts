import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import { civilDateSchema } from '@/features/packs/schema/rules'
import { textField, uuidSchema } from './fields'
import type { StepAction } from './params'

type Shape = Record<string, z.ZodType>

export function venueShape(params: StepAction): Shape {
  return params.venue === 'held_hearing'
    ? { hearing_id: uuidSchema, meeting_id: uuidSchema.optional() }
    : {}
}

export function bodySizeShape(params: StepAction): Shape {
  return params.bodySize === true ? { body_size: z.number().int().min(1) } : {}
}

interface Basis {
  choices: { value: string; label: string }[]
  heldHearingChoice?: string
}

function basisOf(params: StepAction): Basis | null {
  return (params.basis as Basis | undefined) ?? null
}

export function basisShape(params: StepAction): Shape {
  const basis = basisOf(params)
  if (basis === null) return {}
  const values = basis.choices.map((c) => c.value) as [string, ...string[]]
  return {
    basis: z.enum(values),
    ...(basis.heldHearingChoice === undefined
      ? {}
      : { legislative_hearing_id: uuidSchema.optional() }),
  }
}

export function derivedShape(params: StepAction): Shape {
  return params.overrideAgainst === undefined
    ? {}
    : {
        vote_override: z.boolean().optional(),
        vote_tie_adoption: z.boolean().optional(),
        vote_late: z.boolean().optional(),
      }
}

function extraFieldsOf(params: StepAction): FormField[] {
  return (params.extraFields as FormField[] | undefined) ?? []
}

function schemaOf(field: FormField): z.ZodType {
  if (field.type === 'select') {
    const values = (field.options ?? []).map((o) => o.value) as [string, ...string[]]
    return z.enum(values)
  }
  if (field.type === 'integer') return z.number().int()
  if (field.type === 'checkbox') return z.boolean()
  if (field.type === 'date') return civilDateSchema
  return z.string().trim().min(1)
}

function memberVotesShape(params: StepAction): Shape {
  return params.excludeSeats !== undefined || params.extraterritorialVotes !== undefined
    ? { member_votes: z.string().trim().min(1) }
    : {}
}

export function extraShape(params: StepAction): Shape {
  return {
    ...Object.fromEntries(
      extraFieldsOf(params).map((f) => [f.key, f.required ? schemaOf(f) : schemaOf(f).optional()]),
    ),
    ...memberVotesShape(params),
  }
}

function memberVotesFields(params: StepAction): FormField[] {
  if (params.excludeSeats === undefined && params.extraterritorialVotes === undefined) return []
  return [
    {
      key: 'member_votes',
      label: 'How each member voted',
      type: 'textarea',
      required: true,
      help: 'One line per member: the membership ID, a bar, then for, against, abstain or recused.',
    },
  ]
}

export function voteExtraFields(params: StepAction): FormField[] {
  const basis = basisOf(params)
  return [
    ...(params.venue === 'held_hearing' ? [textField('hearing_id', 'Hearing', true)] : []),
    ...(params.bodySize === true
      ? [
          {
            key: 'body_size',
            label: 'Members of the body',
            type: 'integer' as const,
            required: true,
          },
        ]
      : []),
    ...(basis === null
      ? []
      : [
          {
            key: 'basis',
            label: 'Basis',
            type: 'select' as const,
            required: true,
            options: basis.choices,
          },
          ...(basis.heldHearingChoice === undefined
            ? []
            : [textField('legislative_hearing_id', 'Council hearing', false)]),
        ]),
    ...extraFieldsOf(params),
    ...memberVotesFields(params),
  ]
}
