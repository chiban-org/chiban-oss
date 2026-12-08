import type { ConfigVersionRow } from '@/features/config/store'
import type { FeeContext, FeeLineResult } from '@/features/fees/computeFees'
import type { FeeScheduleBody, FeeShare } from '@/features/fees/feeSchema'
import { sharedLine } from '@/features/fees/payerShares'
import { computeVestedFees, type VestedFees } from '@/features/vesting/feeModes'
import type { VersionChoice } from '@/features/vesting/modes'

function bodiesOf(versions: VersionChoice): FeeScheduleBody[] {
  const rows: ConfigVersionRow[] =
    'use' in versions
      ? [versions.use]
      : 'lowerOf' in versions
        ? [...versions.lowerOf]
        : [versions.split.vested, versions.split.current]
  return rows.map((r) => r.body as FeeScheduleBody)
}

function sharesByCode(versions: VersionChoice): Map<string, readonly FeeShare[]> {
  const byCode = new Map<string, readonly FeeShare[]>()
  for (const body of bodiesOf(versions)) {
    for (const l of body.lines) {
      if (l.shares !== undefined && !byCode.has(l.code)) byCode.set(l.code, l.shares)
    }
  }
  return byCode
}

export function vestedFeesWithShares(
  versions: VersionChoice,
  ctx: FeeContext,
  quantity: { field: string; vestedUnits: number } | null,
): VestedFees {
  const fees = computeVestedFees(versions, { ...ctx, deferPayerShares: true }, quantity)
  const shares = sharesByCode(versions)
  const lines: FeeLineResult[] = fees.computation.lines.map((l) =>
    sharedLine(l, shares.get(l.code)),
  )
  const totalCents = fees.computation.complete
    ? lines.reduce((sum, l) => sum + ('value' in l.amount ? l.amount.value : 0), 0)
    : null
  return { ...fees, computation: { ...fees.computation, lines, totalCents } }
}
