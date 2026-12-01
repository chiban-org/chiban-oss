import type { DueInput } from '@/features/clocks/computeDue'
import type { CountingPolicy } from '@/features/packs/schema'

type PeriodKind = Pick<DueInput, 'clockType' | 'direction'>

export function closedDayMove(
  policy: CountingPolicy,
  input: PeriodKind,
): 'next' | 'previous' | 'stay' {
  if (input.direction === 'before') {
    const { move } = policy.beforeDirection
    if (move === 'earlier') return 'previous'
    return move === 'later' ? 'next' : 'stay'
  }
  const { scope } = policy.rollForward
  if (scope === 'every_after_period') return 'next'
  return scope === 'after_filing_windows' && input.clockType === 'filing_window' ? 'next' : 'stay'
}

export function rollsForward(policy: CountingPolicy, input: PeriodKind): boolean {
  return closedDayMove(policy, input) === 'next'
}

export function shortPeriodApplies(policy: CountingPolicy, length: DueInput['length']): boolean {
  const { underDays } = policy.shortPeriod
  return length.unit === 'days' && underDays !== null && length.value < underDays
}
