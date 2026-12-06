import { z } from 'zod'
import { OnlyWhenSchema } from '@/features/packs/schema/factConditions'
import { EventKeySchema } from '@/features/packs/schema/startEvents'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'

export const EFFECT_KEYS = [
  'start_follow_up',
  'adjust_clock',
  'emit_on_parent',
  'place_hold',
  'release_hold',
  'add_decision_node',
  'reverse_fees',
  'supersede',
  'suspend_parent',
  'resume_parent',
  'reverse_parent',
  'remand_parent',
  'supersede_parent',
  'close_related',
  'resubmission_bar',
  'restore_review_period',
] as const

export type EffectKey = (typeof EFFECT_KEYS)[number]

export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  start_follow_up: z.strictObject({ type: z.literal('start_follow_up'), clock: z.string().min(1) }),
  adjust_clock: z.strictObject({
    type: z.literal('adjust_clock'),
    clock: z.string().min(1),
    kind: z.enum(['extension', 'tolling']),
    days: z.number().int().min(1).max(365),
    reason: z.string().min(1),
  }),
  emit_on_parent: z.strictObject({ type: z.literal('emit_on_parent'), event: EventKeySchema }),
  place_hold: z.strictObject({
    type: z.literal('place_hold'),
    holdKind: z.string().min(1),
    target: z.enum(['self', 'parent']),
  }),
  add_decision_node: z.strictObject({
    type: z.literal('add_decision_node'),
    kind: z.enum(['legislative_decision', 'planning_decision', 'administrative_decision']),
  }),
  reverse_fees: z.strictObject({
    type: z.literal('reverse_fees'),
    stage: z.literal('at_approval'),
    leaving: z.array(z.enum(STATE_CATEGORIES)).min(1),
  }),
  supersede: z.strictObject({
    type: z.literal('supersede'),
    transitions: z.array(z.string().min(1)).min(1),
  }),
  suspend_parent: z.strictObject({
    type: z.literal('suspend_parent'),
    holdKind: z.string().min(1),
    link: z.string().min(1),
  }),
  resume_parent: z.strictObject({
    type: z.literal('resume_parent'),
    holdKind: z.string().min(1),
    link: z.string().min(1),
  }),
  reverse_parent: z.strictObject({
    type: z.literal('reverse_parent'),
    link: z.string().min(1),
    transitions: z.array(z.string().min(1)).min(1),
    transition: z.string().min(1),
  }),
  remand_parent: z.strictObject({
    type: z.literal('remand_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
  }),
  supersede_parent: z.strictObject({
    type: z.literal('supersede_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
  }),
  close_related: z.strictObject({
    type: z.literal('close_related'),
    link: z.string().min(1),
    transition: z.string().min(1),
    direction: z.enum(['incoming', 'outgoing']),
  }),
  resubmission_bar: z.strictObject({
    type: z.literal('resubmission_bar'),
    outcomes: z.array(z.string().min(1)).min(1),
    months: z.number().int().min(1),
    appliesWhen: OnlyWhenSchema.optional(),
    citation: z.strictObject({ label: z.string().min(1), url: z.string().url() }),
  }),
  restore_review_period: z.strictObject({ type: z.literal('restore_review_period') }),
  release_hold: z.strictObject({
    type: z.literal('release_hold'),
    holdKind: z.string().min(1),
    target: z.enum(['self', 'parent']),
  }),
}

export type EffectSpec = { type: EffectKey } & Record<string, unknown>
