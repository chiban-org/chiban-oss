import { z } from 'zod'
import {
  VOCABULARY_EFFECT_KEYS,
  VOCABULARY_EFFECT_PARAMS,
} from '@/features/lifecycle/vocabulary/keys'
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
  'cancel_open_inspections',
  'bind_slot',
  'set_parcel_area',
  'move_parent',
  ...VOCABULARY_EFFECT_KEYS,
] as const

export type EffectKey = (typeof EFFECT_KEYS)[number]

const parentWhen = OnlyWhenSchema.optional()
const ifActive = z.literal(true).optional()
const kindInput = z.record(z.string(), z.string()).optional()
const holdTarget = z.enum(['self', 'parent', 'members'])

export const DECISION_NODE_KINDS = [
  'legislative_decision',
  'planning_decision',
  'administrative_decision',
  'appeals_decision',
  'rehearing_outcome',
] as const

export const EFFECT_PARAMS: { [K in EffectKey]: z.ZodType } = {
  start_follow_up: z.strictObject({ type: z.literal('start_follow_up'), clock: z.string().min(1) }),
  adjust_clock: z.strictObject({
    type: z.literal('adjust_clock'),
    clock: z.string().min(1),
    kind: z.enum(['extension', 'tolling']),
    days: z.number().int().min(1).max(365),
    reason: z.string().min(1),
    ifOpen: z.literal(true).optional(),
  }),
  emit_on_parent: z.strictObject({
    type: z.literal('emit_on_parent'),
    event: EventKeySchema,
    outcomes: z.array(z.string().min(1)).min(1).optional(),
    link: z.string().min(1).optional(),
  }),
  place_hold: z.strictObject({
    type: z.literal('place_hold'),
    holdKind: z.string().min(1),
    target: holdTarget,
  }),
  add_decision_node: z.strictObject({
    type: z.literal('add_decision_node'),
    kind: z.enum(DECISION_NODE_KINDS),
    parent: z.literal('challenge_node').optional(),
    nodeOutcomes: z.record(z.string(), z.string().min(1)).optional(),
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
    parentWhen,
  }),
  resume_parent: z.strictObject({
    type: z.literal('resume_parent'),
    holdKind: z.string().min(1),
    link: z.string().min(1),
    parentWhen,
    ifActive,
  }),
  reverse_parent: z.strictObject({
    type: z.literal('reverse_parent'),
    link: z.string().min(1),
    transitions: z.array(z.string().min(1)).min(1),
    transition: z.string().min(1),
    parentWhen,
    kindInput,
  }),
  remand_parent: z.strictObject({
    type: z.literal('remand_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
    parentWhen,
    kindInput,
  }),
  supersede_parent: z.strictObject({
    type: z.literal('supersede_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
    parentWhen,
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
    target: holdTarget,
    ifActive,
  }),
  cancel_open_inspections: z.strictObject({
    type: z.literal('cancel_open_inspections'),
    reason: z.enum(['permit_suspended', 'permit_expired', 'permit_closed']),
  }),
  bind_slot: z.strictObject({
    type: z.literal('bind_slot'),
    slot: z.string().min(1),
    source: z.enum(['party_election', 'agreement']),
  }),
  set_parcel_area: z.strictObject({
    type: z.literal('set_parcel_area'),
    areaKind: z.string().min(1),
  }),
  move_parent: z.strictObject({
    type: z.literal('move_parent'),
    link: z.string().min(1),
    transition: z.string().min(1),
    ifAvailable: z.literal(true).optional(),
  }),
  ...VOCABULARY_EFFECT_PARAMS,
}

export type EffectSpec = { type: EffectKey } & Record<string, unknown>
