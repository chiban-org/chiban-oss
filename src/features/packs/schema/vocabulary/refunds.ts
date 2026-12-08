import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { CitationSchema } from '../primitives'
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

export const REFUND_WHEN = ['met_late', 'elapsed_while_open'] as const

export const RefundRuleSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  clocks: z.array(z.string().min(1)).min(1),
  lines: z.array(z.string().min(1)).min(1),
  amount: RefundAmountSchema,
  when: z.enum(REFUND_WHEN),
  citation: CitationSchema,
})
export type RefundRule = z.infer<typeof RefundRuleSchema>

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {
  refunds: z.array(RefundRuleSchema).optional(),
}
export type Manifest = { refunds?: RefundRule[] }
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

function duplicates(keys: readonly string[]): string[] {
  return [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))]
}

function clockKeys(m: PackManifestData): ReadonlySet<string> {
  return new Set(m.rules.filter((r) => r.kind === 'clock').map((r) => r.key))
}

function refundRuleIssues(m: PackManifestData, refund: RefundRule): string[] {
  const clocks = clockKeys(m)
  return refund.clocks
    .filter((c) => !clocks.has(c))
    .map((c) => `Refund ${refund.key} names clock ${c}, which the pack does not declare.`)
}

function effectIssues(m: PackManifestData, refunds: ReadonlySet<string>): string[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? [])
        .filter((e) => e.type === 'refund_fee' && !refunds.has(e.refund as string))
        .map(
          (e) =>
            `Lifecycle ${l.key}@${String(l.version)} move ${t.key} settles refund ${String(e.refund)}, which the pack does not declare.`,
        ),
    ),
  )
}

export function issues(m: PackManifestData): string[] {
  const refunds = m.refunds ?? []
  const keys = refunds.map((r) => r.key)
  return [
    ...duplicates(keys).map((key) => `Refund ${key} is declared twice.`),
    ...refunds.flatMap((r) => refundRuleIssues(m, r)),
    ...effectIssues(m, new Set(keys)),
  ]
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
