import { z } from 'zod'

export const GATEABLE_PROVISION_KINDS = ['building_code'] as const
export type GateableProvisionKind = (typeof GATEABLE_PROVISION_KINDS)[number]

const OptionCitationSchema = z.object({
  label: z.string().min(1),
  url: z.string().url().nullable(),
})
const LocalOptionGatesSchema = z.object({
  classifications: z.array(z.string().min(1)),
  provisionKinds: z.array(z.enum(GATEABLE_PROVISION_KINDS)),
})
export const LocalOptionConditionSchema = z.union([
  z.object({ option: z.string().min(1), is: z.boolean() }),
  z.object({ option: z.string().min(1), in: z.array(z.string().min(1)).min(1) }),
])
const optionBase = {
  key: z.string().min(1),
  label: z.string().min(1),
  historyLabel: z.string().min(1).optional(),
  citation: OptionCitationSchema,
  gates: LocalOptionGatesSchema,
  help: z.string().min(1).optional(),
  requires: LocalOptionConditionSchema.optional(),
}
export const OnOffOptionSchema = z.object({
  ...optionBase,
  kind: z.literal('on_off'),
  default: z.boolean(),
})
export const ChoiceOptionSchema = z.object({
  ...optionBase,
  kind: z.literal('choice'),
  choices: z.array(z.object({ key: z.string().min(1), label: z.string().min(1) })),
  none: z.object({ label: z.string().min(1) }).nullable(),
  default: z.string().min(1).nullable(),
})
export const LocalOptionSchema = z.discriminatedUnion('kind', [
  OnOffOptionSchema,
  ChoiceOptionSchema,
])
export const TownFactSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  historyLabel: z.string().min(1).optional(),
  choices: z
    .array(z.object({ key: z.string().min(1), label: z.string().min(1) }))
    .min(1)
    .optional(),
})
export const LocalOptionConstraintSchema = z.object({
  fact: z.string().min(1),
  above: z.number().int().min(0),
  option: z.string().min(1),
  mustBe: z.union([z.boolean(), z.string().min(1)]),
  refusal: z.string().min(1),
})
export const LocalOptionsDeclarationSchema = z.object({
  options: z.array(LocalOptionSchema),
  townFacts: z.array(TownFactSchema),
  constraints: z.array(LocalOptionConstraintSchema),
})
export type LocalOption = z.infer<typeof LocalOptionSchema>
export type OnOffOption = z.infer<typeof OnOffOptionSchema>
export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>
export type TownFact = z.infer<typeof TownFactSchema>
export type LocalOptionConstraint = z.infer<typeof LocalOptionConstraintSchema>
export type LocalOptionsDeclaration = z.infer<typeof LocalOptionsDeclarationSchema>
export type LocalOptionCondition = z.infer<typeof LocalOptionConditionSchema>
export type LocalOptionValue = boolean | string | null
export type LocalOptionValues = Readonly<Record<string, LocalOptionValue>>
