import type { FeeContext, FeeLineResult } from '@/features/fees/computeFees'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import { sharedLine } from '@/features/fees/payerShares'
import { computeVestedFees, type VestedFees } from '@/features/vesting/feeModes'
import type { VersionChoice } from '@/features/vesting/modes'

export function vestedFeesWithShares(
  versions: VersionChoice,
  ctx: FeeContext,
  quantity: { field: string; vestedUnits: number } | null,
): VestedFees {
  if (!('split' in versions)) return computeVestedFees(versions, ctx, quantity)
  const fees = computeVestedFees(versions, { ...ctx, deferPayerShares: true }, quantity)
  const body = versions.split.vested.body as FeeScheduleBody
  const shares = new Map(body.lines.map((l) => [l.code, l.shares]))
  const lines: FeeLineResult[] = fees.computation.lines.map((l) =>
    sharedLine(l, shares.get(l.code)),
  )
  const totalCents = fees.computation.complete
    ? lines.reduce((sum, l) => sum + ('value' in l.amount ? l.amount.value : 0), 0)
    : null
  return { ...fees, computation: { ...fees.computation, lines, totalCents } }
}
