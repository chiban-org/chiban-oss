import type { ConfigVersionRow } from '@/features/config/store'
import {
  computeFees,
  type FeeComputation,
  type FeeContext,
  type FeeLineResult,
} from '@/features/fees/computeFees'
import type { FeeExpr, FeeScheduleBody, FeeSource } from '@/features/fees/feeSchema'
import { formatCents } from '@/lib/money'
import { lowerOfLines, splitPerUnit, type VersionChoice } from './modes'

type PerUnit = Extract<FeeExpr, { op: 'per_unit' }>

export interface VestedFees {
  computation: FeeComputation
  scheduleVersionId: string
}

function bodyOf(version: ConfigVersionRow): FeeScheduleBody {
  return version.body as FeeScheduleBody
}

function totalOf(lines: FeeLineResult[]): FeeComputation {
  const complete = lines.every((l) => 'value' in l.amount)
  const totalCents = complete
    ? lines.reduce((acc, l) => acc + ('value' in l.amount ? l.amount.value : 0), 0)
    : null
  return { lines, totalCents, complete }
}

function perUnitLine(body: FeeScheduleBody, code: string): PerUnit | null {
  const expr = body.lines.find((l) => l.code === code)?.expr
  return expr?.op === 'per_unit' ? expr : null
}

function sourceName(source: FeeSource): string {
  return source.kind === 'field' ? source.field : source.what
}

function unitsOf(source: FeeSource, ctx: FeeContext): number | null {
  if (source.kind === 'field') {
    const raw = new Map(Object.entries(ctx.values)).get(source.field)
    const units = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : 0
    return Number.isFinite(units) ? units : 0
  }
  if (source.what === 'dwelling_units') return ctx.facts.dwellingUnits ?? 0
  return ctx.counts.abutters.state === 'known' ? ctx.counts.abutters.value : null
}

function rateOf(centsPerUnit: number): string {
  return Number.isInteger(centsPerUnit)
    ? formatCents(centsPerUnit)
    : `$${(centsPerUnit / 100).toFixed(4)}`
}

function cappedAt(code: string, cents: number, ctx: FeeContext): number {
  const cap = ctx.caps?.find((c) => c.feeCode === code)
  return cap === undefined ? cents : Math.min(cents, cap.maxCents)
}

interface Split {
  vested: FeeScheduleBody
  current: FeeScheduleBody
  vestedUnits: number
  quantityField: string
}

function splitLine(line: FeeLineResult, split: Split, ctx: FeeContext): FeeLineResult {
  if (!('value' in line.amount) || line.amount.source === 'manual_override') return line
  const vestedExpr = perUnitLine(split.vested, line.code)
  if (vestedExpr === null || sourceName(vestedExpr.source) !== split.quantityField) return line
  const units = unitsOf(vestedExpr.source, ctx)
  if (units === null) return line
  const currentCents =
    perUnitLine(split.current, line.code)?.centsPerUnit ?? vestedExpr.centsPerUnit
  const cents = splitPerUnit({
    units,
    vestedUnits: split.vestedUnits,
    vestedCents: vestedExpr.centsPerUnit,
    currentCents,
  })
  const atVested = Math.min(units, Math.max(0, split.vestedUnits))
  return {
    ...line,
    amount: { ...line.amount, value: cappedAt(line.code, cents, ctx) },
    explanation: [
      `Vested rate of ${rateOf(vestedExpr.centsPerUnit)} per unit for ${atVested} of ${units} units`,
      `Current rate of ${rateOf(currentCents)} per unit for the other ${units - atVested}`,
    ],
  }
}

export function computeVestedFees(
  versions: VersionChoice,
  ctx: FeeContext,
  quantity: { field: string; vestedUnits: number } | null,
): VestedFees {
  if ('use' in versions) {
    return {
      computation: computeFees(bodyOf(versions.use), ctx),
      scheduleVersionId: versions.use.id,
    }
  }
  if ('lowerOf' in versions) {
    const [vested, current] = versions.lowerOf
    const lines = lowerOfLines(
      computeFees(bodyOf(vested), ctx).lines,
      computeFees(bodyOf(current), ctx).lines,
    )
    return { computation: totalOf(lines), scheduleVersionId: vested.id }
  }
  const { vested, current } = versions.split
  const split: Split = {
    vested: bodyOf(vested),
    current: bodyOf(current),
    vestedUnits: quantity?.vestedUnits ?? 0,
    quantityField: quantity?.field ?? '',
  }
  const lines = computeFees(split.vested, ctx).lines.map((l) => splitLine(l, split, ctx))
  return { computation: totalOf(lines), scheduleVersionId: vested.id }
}
