import type { Accrual } from '@/features/packs/schema/vocabulary/refunds'
import { type CivilDate, daysBetween } from '@/types/civilDate'

const DAYS_PER_YEAR = 365n
const WHOLE = 10_000n

export function accruedCents(
  principal: number,
  accrual: Accrual | null,
  from: CivilDate,
  to: CivilDate,
): number {
  const days = Math.max(daysBetween(from, to), 0)
  if (accrual === null || days === 0) return 0
  if (accrual.kind === 'per_day') {
    const owed = accrual.cents * days
    return accrual.capCents === undefined ? owed : Math.min(owed, accrual.capCents)
  }
  const scaled = BigInt(principal) * BigInt(accrual.bpsPerYear) * BigInt(days)
  const divisor = DAYS_PER_YEAR * WHOLE
  return Number((scaled + divisor / 2n) / divisor)
}
