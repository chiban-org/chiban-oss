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

export function closedDayMoveWording(
  policy: CountingPolicy,
  input: PeriodKind,
): { target: string; citation: string } | null {
  const move = closedDayMove(policy, input)
  if (move === 'stay') return null
  return {
    target: move === 'next' ? 'next business day' : 'business day before',
    citation:
      input.direction === 'after' ? policy.rollForward.citation : policy.beforeDirection.citation,
  }
}

export function shortPeriodApplies(policy: CountingPolicy, length: DueInput['length']): boolean {
  const { underDays } = policy.shortPeriod
  return length.unit === 'days' && underDays !== null && length.value < underDays
}

export function recommendsEarlier(input: Pick<DueInput, 'direction' | 'policy'>): boolean {
  const { beforeDirection } = input.policy
  return (
    input.direction === 'before' &&
    beforeDirection.move === 'later' &&
    beforeDirection.recommendEarlier === true
  )
}
