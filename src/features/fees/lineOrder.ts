import { AppError, ErrorIds } from '@/constants/errorIds'
import type { FeeContext, FeeLineResult } from '@/features/fees/computeFees'
import type { FeeExpr, FeeScheduleBody, FeeStage } from '@/features/fees/feeSchema'
import { err, ok, type Result } from '@/types/result'

export type Priced = ReadonlyMap<string, FeeLineResult>

export interface OrderedLine {
  code: string
  expr: FeeExpr
}

export type LineOrderError = { cycle: string[] } | { line: string; unknown: string }

export function lineRefs(expr: FeeExpr): string[] {
  switch (expr.op) {
    case 'line':
      return [expr.code]
    case 'percent_of':
      return [...expr.codes]
    case 'minimum':
    case 'conditional_multiplier':
    case 'cap_by_linked':
      return lineRefs(expr.of)
    case 'sum':
      return expr.of.flatMap(lineRefs)
    case 'flat':
    case 'per_unit':
    case 'tiered':
      return []
  }
}

export function lineOrder(lines: readonly OrderedLine[]): Result<string[], LineOrderError> {
  const refs = new Map(lines.map((l) => [l.code, [...new Set(lineRefs(l.expr))]]))
  for (const l of lines) {
    const missing = refs.get(l.code)?.find((code) => !refs.has(code))
    if (missing !== undefined) return err({ line: l.code, unknown: missing })
  }
  const done = new Set<string>()
  const order: string[] = []
  const visit = (code: string, path: string[]): string[] | null => {
    if (done.has(code)) return null
    const seen = path.indexOf(code)
    if (seen >= 0) return [...path.slice(seen), code]
    for (const next of refs.get(code) ?? []) {
      const cycle = visit(next, [...path, code])
      if (cycle !== null) return cycle
    }
    done.add(code)
    order.push(code)
    return null
  }
  for (const l of lines) {
    const cycle = visit(l.code, [])
    if (cycle !== null) return err({ cycle })
  }
  return ok(order)
}

export function linesRead(lines: readonly OrderedLine[], codes: readonly string[]): Set<string> {
  const exprs = new Map(lines.map((l) => [l.code, l.expr]))
  const read = new Set<string>()
  const pending = [...codes]
  for (let code = pending.pop(); code !== undefined; code = pending.pop()) {
    if (read.has(code)) continue
    read.add(code)
    const expr = exprs.get(code)
    if (expr !== undefined) pending.push(...lineRefs(expr))
  }
  return read
}

export function pricingOrder(schedule: FeeScheduleBody, stage: FeeStage): string[] {
  const order = lineOrder(schedule.lines)
  if (!order.ok) {
    throw new AppError(ErrorIds.CFG_SCHEMA_FAIL, lineOrderIssue(order.error).message, {
      schedule: schedule.key,
    })
  }
  const stageCodes = schedule.lines.filter((l) => l.due === stage).map((l) => l.code)
  const read = linesRead(schedule.lines, stageCodes)
  return order.value.filter((code) => read.has(code))
}

export function lineOrderIssue(error: LineOrderError): { line: string; message: string } {
  if ('cycle' in error) {
    const line = error.cycle[0] ?? ''
    return {
      line,
      message: `Fee line ${line} refers to itself through ${error.cycle.join(' -> ')}.`,
    }
  }
  return {
    line: error.line,
    message: `Fee line ${error.line} refers to ${error.unknown}, which the schedule does not have.`,
  }
}

export function percentText(basisPoints: number): string {
  return `${basisPoints / 100}%`
}

export function referencedLines(
  codes: readonly string[],
  priced: Priced,
): Result<{ cents: bigint; labels: string[] }, string> {
  let cents = 0n
  const labels: string[] = []
  for (const code of codes) {
    const ref = priced.get(code)
    if (ref === undefined) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A fee line was read before it was priced', {
        code,
      })
    }
    if (!('value' in ref.amount)) return err(ref.amount.pending)
    cents += BigInt(ref.amount.value)
    labels.push(ref.label)
  }
  return ok({ cents, labels })
}

export function linkedCents(
  expr: Extract<FeeExpr, { op: 'cap_by_linked' }>,
  ctx: FeeContext,
): number | undefined {
  const lines = new Map(Object.entries(ctx.linkedLines ?? {})).get(expr.link)
  return lines === undefined ? undefined : new Map(Object.entries(lines)).get(expr.line)
}
