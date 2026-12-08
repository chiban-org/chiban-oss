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

export const PAYABLE_KINDS = ['refund', 'interest', 'penalty', 'escrow_refund', 'other'] as const
export type PayableKind = (typeof PAYABLE_KINDS)[number]

export const AccrualSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('interest'), bpsPerYear: z.number().int().positive() }),
  z.strictObject({
    kind: z.literal('per_day'),
    cents: z.number().int().positive(),
    capCents: z.number().int().positive().optional(),
  }),
])
export type Accrual = z.infer<typeof AccrualSchema>

export const PayableKindRuleSchema = z.strictObject({
  kind: z.enum(PAYABLE_KINDS),
  payeeAnyone: z.literal(true).optional(),
  citation: CitationSchema,
})
export type PayableKindRule = z.infer<typeof PayableKindRuleSchema>

export const EscrowKindSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  lowBalanceBps: bps,
  holdKind: z.string().min(1),
  interest: z
    .strictObject({
      minBalanceCents: z.number().int().nonnegative(),
      bpsPerYear: z.number().int().positive(),
    })
    .optional(),
  citation: CitationSchema,
})
export type EscrowKind = z.infer<typeof EscrowKindSchema>

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {
  refunds: z.array(RefundRuleSchema).optional(),
  payableKinds: z.array(PayableKindRuleSchema).optional(),
  escrowKinds: z.array(EscrowKindSchema).optional(),
}
export type Manifest = {
  refunds?: RefundRule[]
  payableKinds?: PayableKindRule[]
  escrowKinds?: EscrowKind[]
}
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
  return [
    ...refund.clocks
      .filter((c) => !clocks.has(c))
      .map((c) => `Refund ${refund.key} names clock ${c}, which the pack does not declare.`),
    ...duplicates(refund.lines).map(
      (line) => `Refund ${refund.key} names fee line ${line} twice in lines.`,
    ),
  ]
}

function partlyShared(a: RefundRule, b: RefundRule): boolean {
  const shared = a.lines.filter((code) => b.lines.includes(code)).length
  return shared > 0 && (shared < new Set(a.lines).size || shared < new Set(b.lines).size)
}

function overlapIssues(refunds: readonly RefundRule[]): string[] {
  return refunds.flatMap((a, i) =>
    refunds
      .slice(i + 1)
      .filter((b) => partlyShared(a, b))
      .map((b) => `Refunds ${a.key} and ${b.key} share some fee lines in lines but not all.`),
  )
}

type Transition = Lifecycle['transitions'][number]
type Effect = NonNullable<Transition['effects']>[number]

function moneyFieldOf(t: Transition, key: string): boolean {
  const fields = (t.action.extraFields as { key: string; type: string }[] | undefined) ?? []
  return fields.some((f) => f.key === key && f.type === 'money')
}

function owesIssues(m: PackManifestData, where: string, t: Transition, e: Effect): string[] {
  const out: string[] = []
  const field = e.centsField as string | undefined
  if ((e.cents === undefined) === (field === undefined)) {
    out.push(`${where} must give exactly one of cents and centsField.`)
  }
  if (field !== undefined && !moneyFieldOf(t, field)) {
    out.push(`${where} reads cents from ${field}, which is not a money field of the move.`)
  }
  if (!(m.payableKinds ?? []).some((k) => k.kind === e.kind)) {
    out.push(`${where} owes payable kind ${String(e.kind)}, which the pack does not declare.`)
  }
  return out
}

function escrowEffectIssues(m: PackManifestData, where: string, t: Transition, e: Effect) {
  const out: string[] = []
  if (!(m.escrowKinds ?? []).some((k) => k.key === e.kind)) {
    out.push(`${where} names escrow kind ${String(e.kind)}, which the pack does not declare.`)
  }
  const field = e.initialCentsField as string | undefined
  if (e.type === 'open_escrow' && field !== undefined && !moneyFieldOf(t, field)) {
    out.push(
      `${where} reads the initial deposit from ${field}, which is not a money field of the move.`,
    )
  }
  return out
}

const ESCROW_EFFECTS: readonly string[] = ['open_escrow', 'close_escrow']

function effectIssue(m: PackManifestData, refunds: ReadonlySet<string>) {
  return (where: string, t: Transition, e: Effect): string[] => {
    if (e.type === 'town_owes') return owesIssues(m, where, t, e)
    if (ESCROW_EFFECTS.includes(e.type)) return escrowEffectIssues(m, where, t, e)
    if (e.type !== 'refund_fee' || refunds.has(e.refund as string)) return []
    return [`${where} settles refund ${String(e.refund)}, which the pack does not declare.`]
  }
}

function effectIssues(m: PackManifestData, refunds: ReadonlySet<string>): string[] {
  const check = effectIssue(m, refunds)
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? []).flatMap((e) =>
        check(`Lifecycle ${l.key}@${String(l.version)} move ${t.key}`, t, e),
      ),
    ),
  )
}

function unguardedReleaseIssues(m: PackManifestData, kind: EscrowKind): string[] {
  const hold = (m.holdKinds ?? []).find((h) => h.key === kind.holdKind)
  return (hold?.onRelease ?? [])
    .filter((e) => e.type === 'adjust_clock' && e.ifOpen !== true)
    .map(
      (e) =>
        `Escrow kind ${kind.key} holds with ${kind.holdKind}, whose release adjusts clock ${String(e.clock)} without holdKinds.onRelease.ifOpen, so the escrow could not close once that clock stops.`,
    )
}

function escrowKindIssues(m: PackManifestData): string[] {
  const kinds = m.escrowKinds ?? []
  const holds = new Set((m.holdKinds ?? []).map((h) => h.key))
  return [
    ...duplicates(kinds.map((k) => k.key)).map((key) => `Escrow kind ${key} is declared twice.`),
    ...kinds
      .filter((k) => !holds.has(k.holdKind))
      .map(
        (k) => `Escrow kind ${k.key} holds with ${k.holdKind}, which the pack does not declare.`,
      ),
    ...kinds.flatMap((k) => unguardedReleaseIssues(m, k)),
  ]
}

export function issues(m: PackManifestData): string[] {
  const refunds = m.refunds ?? []
  const keys = refunds.map((r) => r.key)
  return [
    ...duplicates(keys).map((key) => `Refund ${key} is declared twice.`),
    ...duplicates((m.payableKinds ?? []).map((k) => k.kind)).map(
      (kind) => `Payable kind ${kind} is declared twice.`,
    ),
    ...refunds.flatMap((r) => refundRuleIssues(m, r)),
    ...overlapIssues(refunds),
    ...escrowKindIssues(m),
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
