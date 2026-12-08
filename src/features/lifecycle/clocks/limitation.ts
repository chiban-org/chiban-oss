import type { FactClock } from '@/features/lifecycle/facts/types'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { payloadDate } from './payloadLength'

export interface BarringRule {
  key: string
  bars?: readonly string[]
}

const BARRING_STATUSES: ReadonlySet<FactClock['status']> = new Set(['running', 'overdue', 'lapsed'])

export function barredBy(
  clocks: readonly FactClock[],
  rules: readonly BarringRule[],
  transitionKey: string,
  on: CivilDate,
): { ruleKey: string; due: CivilDate } | null {
  for (const clock of clocks) {
    const rule = rules.find((r) => r.key === clock.ruleKey)
    if (rule?.bars?.includes(transitionKey) !== true) continue
    if (clock.currentDue === null || !BARRING_STATUSES.has(clock.status)) continue
    if (compareCivil(on, clock.currentDue) === 1) {
      return { ruleKey: clock.ruleKey, due: clock.currentDue }
    }
  }
  return null
}

export function startFromDate(
  startFrom: { field: string },
  payload: Readonly<Record<string, unknown>>,
): CivilDate | null {
  return payloadDate(payload, startFrom.field)
}
