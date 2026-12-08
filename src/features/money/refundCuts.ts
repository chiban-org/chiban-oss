import { and, eq, isNotNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { type LineCut, refundSettlements, townPayables } from '@/db/schema'
import type { FeeComputation } from '@/features/fees/computeFees'
import { isCumulativeStage } from '@/features/ledger/lineTotals'
import { loadPack } from '@/features/packs/loadPack'
import { formatCents } from '@/lib/money'

export const SETTLED_LABEL = 'refunds already settled'

export function lowerByCode(
  computation: FeeComputation,
  cuts: ReadonlyMap<string, number>,
  label: string,
): FeeComputation & { totalCents: number } {
  const lines = computation.lines.map((line) => {
    const asked = cuts.get(line.code) ?? 0
    if (asked <= 0 || !('value' in line.amount)) return line
    const cut = Math.min(asked, line.amount.value)
    return {
      ...line,
      amount: { ...line.amount, value: line.amount.value - cut },
      explanation: [...line.explanation, `Lowered by ${formatCents(cut)}: ${label}.`],
    }
  })
  const total = lines.reduce((sum, l) => sum + ('value' in l.amount ? l.amount.value : 0), 0)
  return { ...computation, lines, totalCents: total }
}

export function creditByCode(
  computation: FeeComputation,
  cuts: ReadonlyMap<string, number>,
  label: string,
): FeeComputation & { totalCents: number } {
  const lines = computation.lines.flatMap(({ payerShares: _shares, ...line }) => {
    const cut = cuts.get(line.code) ?? 0
    if (cut <= 0 || !('value' in line.amount)) return []
    return [
      {
        ...line,
        amount: { ...line.amount, value: -cut },
        explanation: [`Refunded ${formatCents(cut)}: ${label}.`],
      },
    ]
  })
  const total = lines.reduce((sum, l) => sum + l.amount.value, 0)
  return { ...computation, lines, totalCents: total }
}

export function cutsOnStage(cuts: readonly LineCut[], stage: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const cut of cuts) {
    if (cut.stage === stage) out.set(cut.feeCode, (out.get(cut.feeCode) ?? 0) + cut.cents)
  }
  return out
}

async function settledCuts(tx: Tx, applicationId: string): Promise<LineCut[]> {
  const settled = await tx
    .select({ cuts: refundSettlements.lineCuts })
    .from(refundSettlements)
    .where(
      and(
        eq(refundSettlements.caseKind, 'application'),
        eq(refundSettlements.caseId, applicationId),
      ),
    )
  const paidOut = await tx
    .select({ cuts: townPayables.lineCuts })
    .from(townPayables)
    .where(
      and(
        eq(townPayables.caseKind, 'application'),
        eq(townPayables.caseId, applicationId),
        isNotNull(townPayables.closedOn),
      ),
    )
  return [...settled, ...paidOut].flatMap((r) => r.cuts)
}

export async function keepRefundCuts(
  tx: Tx,
  applicationId: string,
  stage: string,
  computation: FeeComputation,
): Promise<FeeComputation> {
  if ((loadPack().refunds ?? []).length === 0 || isCumulativeStage(stage)) return computation
  const cuts = cutsOnStage(await settledCuts(tx, applicationId), stage)
  return cuts.size === 0 ? computation : lowerByCode(computation, cuts, SETTLED_LABEL)
}
