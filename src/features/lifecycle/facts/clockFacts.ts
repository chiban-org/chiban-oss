import type { FactCondition } from '@/features/packs/schema/factConditions'
import { compareCivil } from '@/types/civilDate'
import type { FactContext } from './types'

const DEADLINE_STATUSES: readonly string[] = ['running', 'overdue', 'lapsed']

export function clockDeadlineHolds(
  ctx: FactContext,
  when: Extract<FactCondition, { fact: 'clockDeadline' }>,
): boolean {
  const reference = ctx.moveOn ?? ctx.today
  const latest = ctx.clocks.filter((c) => c.ruleKey === when.clock).at(-1)
  const passed =
    reference !== null &&
    latest !== undefined &&
    latest.currentDue !== null &&
    DEADLINE_STATUSES.includes(latest.status) &&
    compareCivil(latest.currentDue, reference) === -1
  return passed === when.passed
}

export function clocksOpenHolds(
  ctx: FactContext,
  when: Extract<FactCondition, { fact: 'clocksOpen' }>,
): boolean {
  return ctx.clocks.some((c) => c.status === 'running' || c.status === 'overdue') === when.is
}
