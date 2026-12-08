import { and, inArray, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { type AssessedPayerShares, feeAssessments, paymentAttempts } from '@/db/schema'
import {
  type AssessedLine,
  assessedLinesWithParts,
  type LinePart,
  lineKey,
  paidByLine,
} from '@/features/ledger/lineTotals'
import type { AllocationInput, FeeStageKey } from '@/features/ledger/types'

export interface PayerBalance {
  payer: string
  assessedCents: number
  paidCents: number
  dueCents: number
}

export interface FeeBalanceLine {
  stage: FeeStageKey
  feeCode: string
  label: string
  feeAssessmentId: string
  assessedCents: number
  paidCents: number
  dueCents: number
  payers?: PayerBalance[]
}

export interface FeeBalance {
  lines: FeeBalanceLine[]
  dueCents: number
  pendingAttempts: number
  unknownAttempts: number
}

async function countAttempts(
  db: DbOrTx,
  applicationId: string,
): Promise<{ pendingAttempts: number; unknownAttempts: number }> {
  const [row] = await db
    .select({
      pending: sql<number>`count(*) filter (where ${paymentAttempts.outcomeUnknown} = false)::int`,
      unknown: sql<number>`count(*) filter (where ${paymentAttempts.outcomeUnknown})::int`,
    })
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.state, ['pending', 'authorized']),
        sql`${paymentAttempts.plannedAllocations} @> ${JSON.stringify([{ applicationId }])}::jsonb`,
      ),
    )
  return { pendingAttempts: row?.pending ?? 0, unknownAttempts: row?.unknown ?? 0 }
}

async function sharesByAssessment(
  db: DbOrTx,
  assessmentIds: readonly string[],
): Promise<Map<string, AssessedPayerShares>> {
  const ids = [...new Set(assessmentIds)]
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: feeAssessments.id, payerShares: feeAssessments.payerShares })
    .from(feeAssessments)
    .where(inArray(feeAssessments.id, ids))
  return new Map(rows.flatMap((r) => (r.payerShares === null ? [] : [[r.id, r.payerShares]])))
}

type PartyShare = { payer: string; cents: number }

function inProportion(total: number, parties: readonly PartyShare[]): PartyShare[] {
  const sum = parties.reduce((acc, p) => acc + p.cents, 0)
  if (sum === total || sum === 0) return [...parties]
  const scaled = parties.map((p) => ({ ...p, cents: Math.floor((total * p.cents) / sum) }))
  const left = total - scaled.reduce((acc, p) => acc + p.cents, 0)
  return scaled.map((p, i) => (i === 0 ? { ...p, cents: p.cents + left } : p))
}

function partiesOf(
  line: AssessedLine,
  parts: readonly LinePart[],
  shares: ReadonlyMap<string, AssessedPayerShares>,
): PartyShare[] {
  const merged = new Map<string, number>()
  for (const part of parts) {
    const parties = (
      new Map(Object.entries(shares.get(part.feeAssessmentId) ?? {})).get(line.feeCode) ?? []
    ).filter((s) => s.payer !== 'town')
    for (const p of inProportion(part.assessedCents, parties)) {
      merged.set(p.payer, (merged.get(p.payer) ?? 0) + p.cents)
    }
  }
  return [...merged].map(([payer, cents]) => ({ payer, cents }))
}

function payersOf(
  line: AssessedLine,
  parties: readonly PartyShare[],
  paidCents: number,
): { payers?: PayerBalance[] } {
  if (parties.length === 0) return {}
  let paidLeft = paidCents
  return {
    payers: inProportion(line.assessedCents, parties).map((p) => {
      const paid = Math.min(p.cents, paidLeft)
      paidLeft -= paid
      return { payer: p.payer, assessedCents: p.cents, paidCents: paid, dueCents: p.cents - paid }
    }),
  }
}

export async function feeBalance(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<FeeBalance> {
  signal.throwIfAborted()
  const { lines: assessed, parts } = await assessedLinesWithParts(db, applicationId)
  const paid = await paidByLine(db, applicationId)
  const partsOf = (line: AssessedLine) => parts.get(lineKey(line.stage, line.feeCode)) ?? [line]
  const shares = await sharesByAssessment(
    db,
    assessed.flatMap((line) => partsOf(line).map((p) => p.feeAssessmentId)),
  )
  const lines = assessed.map((line) => {
    const paidCents = paid.get(lineKey(line.stage, line.feeCode)) ?? 0
    return {
      ...line,
      paidCents,
      dueCents: Math.max(0, line.assessedCents - paidCents),
      ...payersOf(line, partiesOf(line, partsOf(line), shares), paidCents),
    }
  })
  return {
    lines,
    dueCents: lines.reduce((sum, l) => sum + l.dueCents, 0),
    ...(await countAttempts(db, applicationId)),
  }
}

export function allocateToDueLines(
  applicationId: string,
  balance: FeeBalance,
  amountCents: number,
): AllocationInput[] {
  const allocations: AllocationInput[] = []
  let left = amountCents
  for (const line of balance.lines) {
    if (left <= 0) break
    const cents = Math.min(left, line.dueCents)
    if (cents <= 0) continue
    allocations.push({
      targetKind: 'fee_assessment_line',
      applicationId,
      feeAssessmentId: line.feeAssessmentId,
      stage: line.stage,
      feeCode: line.feeCode,
      amountCents: cents,
    })
    left -= cents
  }
  return allocations
}
