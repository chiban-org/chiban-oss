import { z } from 'zod'
import { CaseKindSchema } from '@/features/lifecycle/caseRef'
import { EFFECT_KEYS } from '@/features/lifecycle/effects/params'
import { MOVE_PURPOSES } from '@/features/lifecycle/purposes'
import { STEP_TYPE_KEYS } from '@/features/lifecycle/steps/params'
import { OnlyWhenSchema } from './factConditions'
import { HoldKindPhaseFourFields } from './holdKindFields'
import { LinkKindPhaseFourFields } from './linkKindFields'
import { EventKeySchema } from './startEvents'
import { STATE_CATEGORIES } from './stateCategories'
import {
  VOCABULARY_EVENT_FIELDS,
  VOCABULARY_HOLD_KIND_FIELDS,
  VOCABULARY_LINK_KIND_FIELDS,
  VOCABULARY_STATE_FIELDS,
  VOCABULARY_TRANSITION_FIELDS,
} from './vocabulary'

export { STATE_CATEGORIES, type StateCategory, TERMINAL_CATEGORIES } from './stateCategories'

export const RESERVED_ACTORS = [
  'operation_of_law',
  'applicant',
  'town_clerk',
  'state_agency',
  'official',
  'court',
  'third_party_reviewer',
  'third_party_inspector',
  'other_local_government',
] as const
export type ReservedActor = (typeof RESERVED_ACTORS)[number]

export const ROUTE_OPENED_EVENT = 'route_opened' as const
export const RESERVED_EVENTS = [
  'received',
  'completed',
  'issued',
  'decided',
  ROUTE_OPENED_EVENT,
] as const
export type ReservedEvent = (typeof RESERVED_EVENTS)[number]

export const LIFECYCLE_KEY = /^[a-z][a-z0-9]*\.[a-z0-9_]+$/
export const LOCAL_KEY = /^[a-z][a-z0-9_]*$/

const CitationShape = z.object({ label: z.string().min(1), url: z.string().url().nullable() })

export const LifecycleStateSchema = z.object({
  key: z.string().regex(LOCAL_KEY),
  label: z.string().min(1),
  category: z.enum(STATE_CATEGORIES),
  terminal: z.literal(true).optional(),
  optional: z.object({ bypass: z.string().min(1) }).optional(),
  authority: z.string().min(1).optional(),
  portalLabel: z.string().min(1).optional(),
  ...VOCABULARY_STATE_FIELDS,
})
export type LifecycleState = z.infer<typeof LifecycleStateSchema>

export const OperationOfLawSpecSchema = z.object({
  clock: z.string().min(1),
  trigger: z.enum(['on_elapse', 'on_request_after_elapse', 'on_finality', 'on_record']),
  select: z
    .array(
      z.object({
        when: OnlyWhenSchema,
        outcome: z.string().min(1).nullable(),
        text: z.string().min(1).optional(),
      }),
    )
    .min(1)
    .optional(),
  effectiveOn: z.enum(['original_due', 'adjusted_due', 'fired_on', 'request_on', 'clock_start']),
  precondition: OnlyWhenSchema.optional(),
})
export type OperationOfLawSpec = z.infer<typeof OperationOfLawSpecSchema>

const OutcomeTextSchema = z.record(z.string(), z.string().min(1))

export const LifecycleTransitionSchema = z.object({
  key: z.string().regex(LOCAL_KEY),
  label: z.string().min(1),
  from: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  to: z.union([z.string().min(1), z.record(z.string(), z.string().min(1).nullable())]).optional(),
  action: z.looseObject({ type: z.enum(STEP_TYPE_KEYS) }),
  actors: z.array(z.string().min(1)).min(1),
  when: OnlyWhenSchema.optional(),
  emits: z.array(EventKeySchema).optional(),
  outcomeEmits: z.record(z.string(), z.array(EventKeySchema)).optional(),
  effects: z.array(z.looseObject({ type: z.enum(EFFECT_KEYS) })).optional(),
  requiresSwitch: z.string().min(1).optional(),
  purpose: z.enum(MOVE_PURPOSES).optional(),
  reopens: z.literal(true).optional(),
  lateEntry: z.literal(true).optional(),
  outcomeLabels: OutcomeTextSchema.optional(),
  letterText: OutcomeTextSchema.optional(),
  publicText: OutcomeTextSchema.optional(),
  operationOfLaw: OperationOfLawSpecSchema.optional(),
  citation: CitationShape.optional(),
  instanceField: z.string().min(1).optional(),
  ...VOCABULARY_TRANSITION_FIELDS,
})
export type LifecycleTransition = z.infer<typeof LifecycleTransitionSchema>

export function mappedStates(to: LifecycleTransition['to']): string[] {
  if (to === undefined) return []
  if (typeof to === 'string') return [to]
  return Object.values(to).filter((state): state is string => state !== null)
}

export const LifecycleSchema = z.object({
  key: z.string().regex(LIFECYCLE_KEY),
  version: z.number().int().positive(),
  label: z.string().min(1).optional(),
  caseKind: CaseKindSchema,
  initial: z.string().regex(LOCAL_KEY),
  states: z.array(LifecycleStateSchema).min(1),
  transitions: z.array(LifecycleTransitionSchema),
  clockRules: z.array(z.string().min(1)).min(1).optional(),
  lifecycleTransitions: z
    .array(
      z.object({
        fromVersion: z.number().int().positive(),
        states: z.record(z.string(), z.string().min(1)),
      }),
    )
    .optional(),
})
export type Lifecycle = z.infer<typeof LifecycleSchema>

export const LifecycleRoleSchema = z.object({
  key: z.string().regex(LOCAL_KEY),
  label: z.string().min(1),
})
export type LifecycleRole = z.infer<typeof LifecycleRoleSchema>

export const PackEventSchema = z.object({
  key: EventKeySchema,
  label: z.string().min(1),
  ...VOCABULARY_EVENT_FIELDS,
})
export type PackEvent = z.infer<typeof PackEventSchema>

export const PackSwitchSchema = z.object({
  key: EventKeySchema,
  label: z.string().min(1),
  default: z.boolean(),
})
export type PackSwitch = z.infer<typeof PackSwitchSchema>

export const HoldKindSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  pausesClocks: z.array(z.string().min(1)).optional(),
  blocksMoves: z.array(z.string().min(1)).optional(),
  ...HoldKindPhaseFourFields,
  ...VOCABULARY_HOLD_KIND_FIELDS,
})
export type HoldKind = z.infer<typeof HoldKindSchema>

export const LinkKindSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  targetsMove: z.literal(true).optional(),
  mayReopen: z.literal(true).optional(),
  ...LinkKindPhaseFourFields,
  ...VOCABULARY_LINK_KIND_FIELDS,
})
export type LinkKind = z.infer<typeof LinkKindSchema>
