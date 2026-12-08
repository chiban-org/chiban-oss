import type { RefundAmount } from '@/features/packs/schema/vocabulary/refunds'

const WHOLE = 10_000n

export interface RefundInput {
  feeCents: number
  lateUnits: readonly number[]
  businessLateUnits?: readonly number[]
}

function late(input: RefundInput, unit: 'days' | 'business_days'): number[] {
  const units =
    unit === 'business_days' ? (input.businessLateUnits ?? input.lateUnits) : input.lateUnits
  return units.filter((u) => u > 0)
}

function bandBps(
  bands: readonly { upToUnits: number | null; bps: number }[],
  units: number,
): number {
  return bands.find((b) => b.upToUnits === null || units <= b.upToUnits)?.bps ?? 0
}

function scaled(amount: RefundAmount, input: RefundInput): bigint {
  const fee = BigInt(input.feeCents)
  if ('percent' in amount) return fee * BigInt(amount.percent)
  if ('flatCents' in amount) return BigInt(amount.flatCents) * WHOLE
  if ('greaterOf' in amount) {
    return amount.greaterOf.reduce((max, a) => {
      const value = scaled(a, input)
      return value > max ? value : max
    }, 0n)
  }
  if ('perLateUnit' in amount) {
    const { bps, capBps, unit } = amount.perLateUnit
    return late(input, unit).reduce((sum, units) => {
      const owed = fee * BigInt(bps) * BigInt(units)
      const cap = capBps === undefined ? owed : fee * BigInt(capBps)
      return sum + (owed < cap ? owed : cap)
    }, 0n)
  }
  return late(input, amount.unit).reduce(
    (sum, units) => sum + fee * BigInt(bandBps(amount.bands, units)),
    0n,
  )
}

export function refundCents(amount: RefundAmount, input: RefundInput): number {
  const cents = Number((scaled(amount, input) + WHOLE / 2n) / WHOLE)
  return Math.min(cents, input.feeCents)
}
