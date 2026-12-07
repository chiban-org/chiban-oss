import { z } from 'zod'
import { RecipientRoleSchema as AbutterRecipientRoleSchema } from '@/features/abutters/roles'
import { ADJUSTMENT_KINDS } from '@/features/clocks/adjustmentKinds'
import { NOTICE_CHANNELS } from '@/features/notices/channels'
import { PROOF_METHODS } from '@/features/notices/proofMethods'
import { type CivilDate, parseCivilDate } from '@/types/civilDate'
import { BoardKindSchema } from './boards'
import { ConsequenceSchema } from './consequence'
import {
  type ClockLength,
  DECISION_OUTCOMES,
  type DecisionOutcome,
  DecisionOutcomeSchema,
  type FactCondition,
  FactConditionSchema,
  LengthSchema,
  type OnlyWhen,
  OnlyWhenSchema,
} from './factConditions'
import { RecurrenceSchema } from './followUps'
import { LocalOptionConditionSchema } from './localOptions'
import {
  EventKeySchema,
  isLegacyEngineEvent,
  LEGACY_ENGINE_EVENTS,
  type LegacyEngineEvent,
  type StartEvent,
  StartEventSchema,
} from './startEvents'
import { STATE_CATEGORIES } from './stateCategories'

export type { ClockLength, DecisionOutcome, FactCondition, LegacyEngineEvent, OnlyWhen, StartEvent }
export {
  DECISION_OUTCOMES,
  DecisionOutcomeSchema,
  EventKeySchema,
  FactConditionSchema,
  isLegacyEngineEvent,
  LEGACY_ENGINE_EVENTS,
  LengthSchema,
  OnlyWhenSchema,
  StartEventSchema,
}

export const civilDateSchema = z
  .string()
  .refine((s) => parseCivilDate(s).ok, 'invalid civil date')
  .transform((s) => s as CivilDate)

export const CitationSchema = z.object({
  label: z.string().min(1),
  url: z.string().url().nullable(),
})

export const OverridePolicySchema = z.discriminatedUnion('policy', [
  z.object({ policy: z.literal('fixed') }),
  z.object({ policy: z.literal('minimum'), floor: z.number() }),
  z.object({ policy: z.literal('maximum'), ceiling: z.number() }),
  z.object({
    policy: z.literal('delegated_choice'),
    range: z.object({ min: z.number(), max: z.number() }).optional(),
    default: z.number(),
  }),
  z.object({ policy: z.literal('locally_prohibited') }),
])
export type OverridePolicy = z.infer<typeof OverridePolicySchema>

export const base = {
  key: z.string().min(1),
  version: z.number().int().positive(),
  label: z.string().min(1),
  citation: z.object({ label: z.string().min(1), url: z.string().url().nullable() }),
}

export const SatisfiedBySchema = z.union([
  z.array(EventKeySchema).min(1),
  z.object({ allOf: z.array(EventKeySchema).min(2) }),
])
export type SatisfiedBy = z.infer<typeof SatisfiedBySchema>

export function satisfierEvents(by: SatisfiedBy | undefined): readonly string[] {
  if (by === undefined) return []
  return Array.isArray(by) ? by : by.allOf
}

export const ClockRuleSchema = z
  .object({
    ...base,
    kind: z.literal('clock'),
    clockType: z.enum(['action_due', 'filing_window', 'notice_lead', 'exercise_by']),
    whose: z.enum(['official', 'board', 'applicant', 'third_party']),
    startEvent: StartEventSchema,
    anchorEvent: EventKeySchema.optional(),
    letterText: z
      .object({ open: z.string().min(1).optional(), lapsed: z.string().min(1).optional() })
      .optional(),
    length: LengthSchema,
    direction: z.enum(['after', 'before']),
    consequence: ConsequenceSchema,
    extension: z.union([
      z.object({ allowed: z.literal(false), note: z.string().min(1) }),
      z.object({
        allowed: z.literal(true),
        by: z.enum(['applicant_consent', 'town_renewal', 'board_good_cause']),
      }),
    ]),
    waivable: z.boolean(),
    waiverConsent: z.literal('applicant_written').optional(),
    allowedAdjustments: z.array(z.enum(ADJUSTMENT_KINDS)).optional(),
    onlyWhen: OnlyWhenSchema.optional(),
    relianceFloorMonths: z.number().int().positive().optional(),
    cancelledBy: z
      .union([StartEventSchema, z.object({ event: StartEventSchema, onlyWhen: OnlyWhenSchema })])
      .optional(),
    satisfiedBy: SatisfiedBySchema.optional(),
    onlyIfHearingScheduled: z.literal(true).optional(),
    continuous: z.literal(true).optional(),
    closureRelief: z.literal(false).optional(),
    recurrence: RecurrenceSchema.optional(),
    countingProfile: z.string().min(1).optional(),
    overridePolicy: OverridePolicySchema,
  })
  .refine(
    (r) =>
      r.direction === 'after' || r.clockType === 'notice_lead' || r.clockType === 'filing_window',
    {
      message: 'before-direction requires clockType notice_lead or filing_window',
      path: ['direction'],
    },
  )
export type ClockRule = z.infer<typeof ClockRuleSchema>

export const GateRuleSchema = z.object({
  ...base,
  kind: z.literal('gate'),
  gateKind: z.literal('statutory'),
  appliesTo: z.array(z.enum(STATE_CATEGORIES)).min(1),
  overridePolicy: z.object({ policy: z.literal('fixed') }),
  appliesWhen: LocalOptionConditionSchema.optional(),
  condition: OnlyWhenSchema.optional(),
})
export type GateRule = z.infer<typeof GateRuleSchema>

export const RecordRuleSchema = z.object({
  ...base,
  kind: z.literal('required_record'),
  fields: z.array(z.string().min(1)).min(1),
  conditionalFields: z
    .array(z.object({ field: z.string().min(1), outcomes: z.array(DecisionOutcomeSchema).min(1) }))
    .optional(),
  overridePolicy: OverridePolicySchema,
})

export type RecordRule = z.infer<typeof RecordRuleSchema>

export const EffectRuleSchema = z.object({
  ...base,
  kind: z.literal('effect'),
  effect: z.enum(['suspend_on_appeal_of_issuance', 'stay_enforcement_on_appeal']).optional(),
  overridePolicy: OverridePolicySchema,
})

export const TownSettingRuleSchema = z.object({
  ...base,
  kind: z.literal('town_setting'),
  unit: z.enum(['months', 'days']),
  overridePolicy: OverridePolicySchema,
})
export type TownSettingRule = z.infer<typeof TownSettingRuleSchema>

export const ListAgeRuleSchema = z.object({
  ...base,
  kind: z.literal('list_age'),
  maxDaysBeforeFiling: z.number().int().positive(),
  overridePolicy: z.object({ policy: z.literal('fixed') }),
})
export type ListAgeRule = z.infer<typeof ListAgeRuleSchema>

export const ProximityRuleSchema = z.object({
  ...base,
  kind: z.literal('proximity'),
  distanceFt: z.number().positive(),
  layer: z.literal('water'),
  recipientRole: z.string().min(1),
  determinationKey: z.string().min(1),
  overridePolicy: z.object({ policy: z.literal('fixed') }),
})
export type ProximityRule = z.infer<typeof ProximityRuleSchema>

export const NoticeRequirementRuleSchema = z.object({
  ...base,
  kind: z.literal('notice_requirement'),
  channel: z.union([
    z.enum(NOTICE_CHANNELS),
    z.object({ townChoice: z.array(z.enum(['public_posting', 'newspaper'])).min(1) }),
  ]),
  recipients: z.union([
    z.object({ roles: z.array(AbutterRecipientRoleSchema).min(1) }),
    z.object({ public: z.literal(true) }),
  ]),
  leadRuleKey: z.string().min(1),
  onlyWhen: z.string().min(1).optional(),
  earliestBefore: z
    .object({ unit: z.literal('days'), value: z.number().int().positive() })
    .optional(),
  stage: z
    .enum(['before_hearing', 'on_receipt', 'before_legislative_hearing'])
    .default('before_hearing'),
  appliesWhen: LocalOptionConditionSchema.optional(),
  proofMethods: z.array(z.enum(PROOF_METHODS)).min(1).optional(),
  proofMethodLabels: z.partialRecord(z.enum(PROOF_METHODS), z.string().min(1)).optional(),
  requiresPropertyLocation: z.literal(true).optional(),
  overridePolicy: OverridePolicySchema,
})
export type NoticeRequirementRule = z.infer<typeof NoticeRequirementRuleSchema>

export const DELIVERY_RECIPIENTS = [
  'applicant',
  'agent',
  'planning_body',
  'governing_body',
] as const
export const DeliveryRecipientSchema = z.enum(DELIVERY_RECIPIENTS)
export type DeliveryRecipient = z.infer<typeof DeliveryRecipientSchema>

export const DELIVERY_METHODS = ['mail', 'hand'] as const
export const DeliveryMethodSchema = z.enum(DELIVERY_METHODS)
export type DeliveryMethod = z.infer<typeof DeliveryMethodSchema>

export const DecisionDeliveryRuleSchema = z.object({
  ...base,
  kind: z.literal('decision_delivery'),
  boardTypes: z.array(BoardKindSchema).min(1),
  recipients: z.array(DeliveryRecipientSchema).min(1),
  methods: z.array(DeliveryMethodSchema).min(1),
  dueRuleKey: z.string().min(1),
  overridePolicy: z.object({ policy: z.literal('fixed') }),
})
export type DecisionDeliveryRule = z.infer<typeof DecisionDeliveryRuleSchema>
