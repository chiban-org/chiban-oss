import type { AssessedPayerShares } from '@/db/schema'
import type { FeeComputation, FeeLineResult } from '@/features/fees/computeFees'
import type { FeeShare } from '@/features/fees/feeSchema'
import { formatCents } from '@/lib/money'

export interface PayerCents {
  payer: FeeShare['payer']
  cents: number
}

const WHOLE = 10_000

export function splitShares(wholeCents: number, shares: readonly FeeShare[]): PayerCents[] {
  const split = shares.map((s) => ({
    payer: s.payer,
    cents: Math.floor((wholeCents * s.basisPoints) / WHOLE),
  }))
  const left = wholeCents - split.reduce((sum, s) => sum + s.cents, 0)
  const first = split.find((s) => s.payer !== 'town') ?? split[0]
  if (first !== undefined) first.cents += left
  return split
}

export function billedCents(payerShares: readonly PayerCents[]): number {
  return payerShares.filter((s) => s.payer !== 'town').reduce((sum, s) => sum + s.cents, 0)
}

export function sharedLine(line: FeeLineResult, shares: readonly FeeShare[] | undefined) {
  if (shares === undefined || !('value' in line.amount)) return line
  const payerShares = splitShares(line.amount.value, shares)
  return {
    ...line,
    amount: { ...line.amount, value: billedCents(payerShares) },
    explanation: [
      ...line.explanation,
      `Split: ${payerShares.map((s) => `${s.payer} ${formatCents(s.cents)}`).join(', ')}`,
    ],
    payerShares,
  }
}

export function payerSharesOf(computation: FeeComputation): AssessedPayerShares | null {
  const shared = computation.lines.flatMap((l) =>
    l.payerShares === undefined ? [] : [[l.code, l.payerShares] as const],
  )
  return shared.length === 0 ? null : Object.fromEntries(shared)
}
