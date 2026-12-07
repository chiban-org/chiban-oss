import { z } from 'zod'
import { EFFECT_KEYS } from '@/features/lifecycle/effects/params'
import { OnlyWhenSchema } from './factConditions'
import { CitationSchema } from './rules'

export const HOLD_EFFECTS = [
  'cancel_open_inspections',
  'adjust_clock',
  'restore_review_period',
] as const

export const HoldEffectSpecSchema = z.looseObject({ type: z.enum(EFFECT_KEYS) })

export const HoldKindPhaseFourFields = {
  pausesClockGroups: z.array(z.string().min(1)).optional(),
  onPlace: z.array(HoldEffectSpecSchema).optional(),
  onRelease: z.array(HoldEffectSpecSchema).optional(),
  admitsAppeals: z.boolean().optional(),
  requires: OnlyWhenSchema.optional(),
  releaseOn: z
    .object({
      events: z.array(z.string().min(1)).optional(),
      clockElapses: z.array(z.string().min(1)).optional(),
    })
    .optional(),
  statusLabel: z.string().min(1).optional(),
  portalStatusLabel: z.string().min(1).optional(),
  citation: CitationSchema.optional(),
}

export const ClockGroupSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  rules: z.array(z.string().min(1)).min(1),
})
export type ClockGroup = z.infer<typeof ClockGroupSchema>
