import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { feeAssessments, refundSettlements, townPayables } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { FeeComputation } from '@/features/fees/computeFees'
import { type AssessedLine, assessedLines, lineKey, paidByLine } from '@/features/ledger/lineTotals'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { RefundAmount, RefundRule } from '@/features/packs/schema/vocabulary/refunds'
import { formatCents } from '@/lib/money'
import { addDays, type CivilDate, compareCivil, dayOfWeek, daysBetween } from '@/types/civilDate'
import { insertPayable } from './payables'
import { refundCents } from './refundAmount'

export interface RefundSettlement {
  reducedCents: number
  payableCents: number
}

export interface SettleInput {
  refundKey: string
  on: CivilDate
  byTransitionId?: string | null
}

export function namesClock(rule: RefundRule, ruleKey: string): boolean {
  return rule.clocks.includes(ruleKey)
}

const COUNTED: readonly ClockRow['status'][] = ['met', 'running', 'overdue', 'lapsed']

type LateUnit = 'days' | 'business_days'

function unitOf(amount: RefundAmount): LateUnit | null {
  if ('perLateUnit' in amount) return amount.perLateUnit.unit
  if ('bands' in amount) return amount.unit
  if (!('greaterOf' in amount)) return null
  for (const inner of amount.greaterOf) {
    const unit = unitOf(inner)
    if (unit !== null) return unit
  }
  return null
}

function lateEnd(clock: ClockRow, on: CivilDate): CivilDate | null {
  if (clock.status === 'met') return clock.metOn as CivilDate | null
  return on
}

async function businessDaysAfter(
  tx: DbOrTx,
  from: CivilDate,
  to: CivilDate,
  signal: AbortSignal,
): Promise<number> {
  const holidays = (await loadTownCalendar(tx, signal)).current
  let count = 0
  for (let d = addDays(from, 1); compareCivil(d, to) <= 0; d = addDays(d, 1)) {
    const weekday = dayOfWeek(d)
    if (weekday !== 0 && weekday !== 6 && !holidays.isHoliday(d)) count += 1
  }
  return count
}

export async function lateUnitsOf(
  tx: DbOrTx,
  ref: CaseRef,
  scope: { rule: RefundRule; on: CivilDate },
  signal: AbortSignal,
): Promise<number[]> {
  const unit = unitOf(scope.rule.amount) ?? 'days'
  const named = (await clocksForCase(tx, ref)).filter(
    (c) => namesClock(scope.rule, c.ruleKey) && COUNTED.includes(c.status),
  )
  const out: number[] = []
  for (const clock of named) {
    const due = clock.currentDue as CivilDate | null
    const end = lateEnd(clock, scope.on)
    if (due === null || end === null || compareCivil(end, due) <= 0) continue
    out.push(
      unit === 'days' ? daysBetween(due, end) : await businessDaysAfter(tx, due, end, signal),
    )
  }
  return out
}

const NOTHING: RefundSettlement = { reducedCents: 0, payableCents: 0 }
const CUMULATIVE_STAGE = 'at_renewal'

export function refundRuleIn(
  rules: readonly RefundRule[] | undefined,
  key: string,
): RefundRule | undefined {
  return (rules ?? []).find((r) => r.key === key)
}

function refundRule(key: string): RefundRule {
  const rule = refundRuleIn(loadPack().refunds, key)
  if (rule === undefined) throw new AppError(ErrorIds.PACK_INVALID, `No refund ${key}`)
  return rule
}

async function loweredAtPayout(tx: Tx, ref: CaseRef, key: string): Promise<number> {
  const [row] = await tx
    .select({
      cents: sql<number>`coalesce(sum(${townPayables.ledgerRefundableCents}), 0)::int`,
    })
    .from(townPayables)
    .where(
      and(
        eq(townPayables.caseKind, ref.kind),
        eq(townPayables.caseId, ref.id),
        eq(townPayables.kind, 'refund'),
        eq(townPayables.sourceKey, key),
        isNotNull(townPayables.closedOn),
      ),
    )
  return row?.cents ?? 0
}

async function settledSoFar(tx: Tx, ref: CaseRef, key: string): Promise<RefundSettlement> {
  const [row] = await tx
    .select({
      reduced: sql<number>`coalesce(sum(${refundSettlements.reducedCents}), 0)::int`,
      payable: sql<number>`coalesce(sum(${refundSettlements.payableCents}), 0)::int`,
    })
    .from(refundSettlements)
    .where(
      and(
        eq(refundSettlements.caseKind, ref.kind),
        eq(refundSettlements.caseId, ref.id),
        eq(refundSettlements.refundKey, key),
      ),
    )
  return { reducedCents: row?.reduced ?? 0, payableCents: row?.payable ?? 0 }
}

export function ruleLines(lines: readonly AssessedLine[], rule: RefundRule): AssessedLine[] {
  return rule.lines.flatMap((code) => lines.filter((l) => l.feeCode === code))
}

export interface Cut {
  line: AssessedLine
  cents: number
}

function cutsFor(lines: readonly AssessedLine[], paid: ReadonlyMap<string, number>, due: number) {
  const cuts: Cut[] = []
  let left = due
  for (const line of lines) {
    if (left <= 0) break
    if (line.stage === CUMULATIVE_STAGE) continue
    const unpaid = line.assessedCents - (paid.get(lineKey(line.stage, line.feeCode)) ?? 0)
    const cents = Math.min(left, Math.max(unpaid, 0))
    if (cents > 0) cuts.push({ line, cents })
    left -= cents
  }
  return cuts
}

export function lowered(computation: FeeComputation, cuts: readonly Cut[], label: string) {
  const lines = computation.lines.map((line) => {
    const cut = cuts.find((c) => c.line.feeCode === line.code)
    if (cut === undefined || !('value' in line.amount)) return line
    return {
      ...line,
      amount: { ...line.amount, value: line.amount.value - cut.cents },
      explanation: [...line.explanation, `Lowered by ${formatCents(cut.cents)}: ${label}.`],
    }
  })
  const total = lines.reduce((sum, l) => sum + ('value' in l.amount ? l.amount.value : 0), 0)
  return { ...computation, lines, totalCents: total }
}

export async function insertLowered(tx: Tx, cuts: readonly Cut[], rule: RefundRule): Promise<void> {
  for (const assessmentId of new Set(cuts.map((c) => c.line.feeAssessmentId))) {
    const [row] = await tx.select().from(feeAssessments).where(eq(feeAssessments.id, assessmentId))
    if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'Assessment is missing')
    const computation = lowered(
      row.computation as FeeComputation,
      cuts.filter((c) => c.line.feeAssessmentId === assessmentId),
      rule.label,
    )
    const [seq] = await tx
      .select({ next: sql<number>`coalesce(max(${feeAssessments.sequence}), 0) + 1` })
      .from(feeAssessments)
      .where(
        and(
          eq(feeAssessments.applicationId, row.applicationId),
          eq(feeAssessments.stage, row.stage),
        ),
      )
    await tx.insert(feeAssessments).values({
      applicationId: row.applicationId,
      stage: row.stage,
      sequence: seq?.next ?? row.sequence + 1,
      scheduleVersionId: row.scheduleVersionId,
      payerShares: row.payerShares,
      computation,
      totalCents: computation.totalCents,
      assessedBy: `Refund: ${rule.label}`,
    })
  }
}

async function record(
  tx: Tx,
  ref: CaseRef,
  rule: RefundRule,
  settled: { input: SettleInput; reduced: number; payable: number },
): Promise<void> {
  const payableId =
    settled.payable > 0
      ? await insertPayable(tx, {
          case: ref,
          kind: 'refund',
          sourceKey: rule.key,
          principalCents: settled.payable,
          ledgerRefundableCents: settled.payable,
          byTransitionId: settled.input.byTransitionId ?? null,
        })
      : null
  await tx.insert(refundSettlements).values({
    caseKind: ref.kind,
    caseId: ref.id,
    refundKey: rule.key,
    settledOn: settled.input.on,
    reducedCents: settled.reduced,
    payableCents: settled.payable,
    payableId,
  })
}

export async function settleRefund(
  tx: Tx,
  ref: CaseRef,
  input: SettleInput,
  signal: AbortSignal,
): Promise<RefundSettlement> {
  signal.throwIfAborted()
  const rule = refundRule(input.refundKey)
  if (ref.kind !== 'application') return NOTHING
  await lockCaseRow(tx, ref)
  const already = await settledSoFar(tx, ref, rule.key)
  const lines = ruleLines(await assessedLines(tx, ref.id), rule)
  const lowered = already.reducedCents + (await loweredAtPayout(tx, ref, rule.key))
  const feeCents = lines.reduce((sum, l) => sum + l.assessedCents, 0) + lowered
  const lateUnits = await lateUnitsOf(tx, ref, { rule, on: input.on }, signal)
  const amount = refundCents(rule.amount, { feeCents, lateUnits })
  const due = amount - already.reducedCents - already.payableCents
  if (due <= 0) return NOTHING
  const cuts = cutsFor(lines, await paidByLine(tx, ref.id), due)
  const reduced = cuts.reduce((sum, c) => sum + c.cents, 0)
  if (reduced > 0) await insertLowered(tx, cuts, rule)
  const payable = due - reduced
  await record(tx, ref, rule, { input, reduced, payable })
  return { reducedCents: reduced, payableCents: payable }
}
