import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { TransitionKeyRef } from './types'

const bps = z.number().int().min(0).max(10000)
const lateUnit = z.enum(['days', 'business_days'])

const BandSchema = z.strictObject({ upToUnits: z.number().int().positive().nullable(), bps })

export const BANDS_OUT_OF_ORDER = 'Refund bands must rise, and only the last band may be open.'

function bandsRise(bands: readonly z.infer<typeof BandSchema>[]): boolean {
  return bands.every((band, i) => {
    const last = i === bands.length - 1
    if (last) return band.upToUnits === null
    const next = bands[i + 1]?.upToUnits
    return band.upToUnits !== null && (next === null || (next ?? 0) > band.upToUnits)
  })
}

export type RefundAmount =
  | { percent: number }
  | { flatCents: number }
  | { greaterOf: readonly RefundAmount[] }
  | { perLateUnit: { unit: 'days' | 'business_days'; bps: number; capBps?: number } }
  | { bands: readonly { upToUnits: number | null; bps: number }[]; unit: 'days' | 'business_days' }

export const RefundAmountSchema: z.ZodType<RefundAmount> = z.lazy(() =>
  z.union([
    z.strictObject({ percent: bps }),
    z.strictObject({ flatCents: z.number().int().nonnegative() }),
    z.strictObject({ greaterOf: z.array(RefundAmountSchema).min(2) }),
    z.strictObject({
      perLateUnit: z.strictObject({ unit: lateUnit, bps, capBps: bps.optional() }),
    }),
    z.strictObject({
      unit: lateUnit,
      bands: z.array(BandSchema).min(1).refine(bandsRise, BANDS_OUT_OF_ORDER),
    }),
  ]),
)

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

export function issues(_m: PackManifestData): string[] {
  return []
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(_m: PackManifestData): string[] {
  return []
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
