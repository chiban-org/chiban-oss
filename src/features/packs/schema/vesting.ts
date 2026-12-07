import { z } from 'zod'
import { CitationSchema } from './rules'

export const SETTING_KINDS = [
  'application_type',
  'form',
  'fee_schedule',
  'condition_library',
  'inspection_checklist',
  'template',
  'local_options',
  'clock_setting',
] as const
export type SettingKind = (typeof SETTING_KINDS)[number]

export const VESTING_MODES = ['as_of', 'window', 'lower_of', 'vested_quantity'] as const

export const VestingModeSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('as_of') }),
  z.object({
    mode: z.literal('window'),
    length: z.object({ unit: z.enum(['days', 'months']), value: z.number().int().positive() }),
  }),
  z.object({ mode: z.literal('lower_of') }),
  z.object({ mode: z.literal('vested_quantity'), quantityField: z.string().min(1) }),
])
export type VestingMode = z.infer<typeof VestingModeSchema>

export const MODES_ONLY_FOR: Partial<Record<VestingMode['mode'], readonly SettingKind[]>> = {
  lower_of: ['fee_schedule', 'clock_setting'],
  vested_quantity: ['fee_schedule'],
}

function isKey(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0
}

const SettingKindKeySchema = z.custom<SettingKind>(isKey)

const DeclaredModeSchema = z.custom<VestingMode>(
  (value) =>
    typeof value === 'object' && value !== null && isKey((value as { mode?: unknown }).mode),
)

export const SettingKindListSchema = z.array(SettingKindKeySchema)

export const VestingKindSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  citation: CitationSchema,
  fixedBy: z
    .array(
      z.object({
        event: z.string().min(1),
        on: z.union([z.literal('case'), z.object({ link: z.string().min(1) })]),
      }),
    )
    .min(1),
  endedBy: z.array(z.string().min(1)).optional(),
  term: z
    .object({ unit: z.enum(['days', 'months']), value: z.number().int().positive() })
    .optional(),
  settings: SettingKindListSchema.min(1),
  modes: z.record(z.string(), DeclaredModeSchema).optional(),
  passesBy: z.string().min(1).optional(),
  runsWithLand: z.literal(true).optional(),
  optInLater: SettingKindListSchema.optional(),
})
export type VestingKind = z.infer<typeof VestingKindSchema>
