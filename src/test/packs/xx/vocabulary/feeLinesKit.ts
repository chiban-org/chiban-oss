import type { FeeComputation, FeeContext, FeeLineResult } from '@/features/fees/computeFees'
import {
  type FeeExpr,
  type FeeScheduleBody,
  FeeScheduleBodySchema,
  type FeeStage,
} from '@/features/fees/feeSchema'

type FeeLine = FeeScheduleBody['lines'][number]
type Shares = NonNullable<FeeLine['shares']>

export const FLAT: FeeExpr = { op: 'flat', cents: 10000 }

export function line(code: string, expr: FeeExpr, shares?: Shares, due?: FeeStage): FeeLine {
  return {
    code,
    label: `Line ${code}`,
    expr,
    due: due ?? 'at_approval',
    ...(shares === undefined ? {} : { shares }),
  }
}

export function schedule(lines: FeeLine[]): FeeScheduleBody {
  return { key: 'xx-fee-lines', lines }
}

export function ctx(extra: Partial<FeeContext> = {}): FeeContext {
  return {
    values: {},
    facts: { classification: null, dwellingUnits: null, afterTheFact: false },
    counts: { abutters: { state: 'known', value: 0, asOf: '2027-03-01' } },
    stage: 'at_approval',
    overrides: [],
    ...extra,
  }
}

export function issues(body: FeeScheduleBody): string[] {
  const parsed = FeeScheduleBodySchema.safeParse(body)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

export function centsOf(result: FeeLineResult | undefined): number | string | null {
  if (result === undefined) return null
  return 'value' in result.amount ? result.amount.value : result.amount.pending
}

export function centsByCode(computation: FeeComputation): [string, number | string | null][] {
  return computation.lines.map((l) => [l.code, centsOf(l)])
}
