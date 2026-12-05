import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { CivilDate } from '@/types/civilDate'

export const FACT_CLOCK_STATUSES = [
  'running',
  'met',
  'overdue',
  'stopped',
  'superseded',
  'lapsed',
] as const
export type ClockStatus = (typeof FACT_CLOCK_STATUSES)[number]

export interface FactEvent {
  key: string
  seq: number
  effectiveOn: CivilDate
}

export interface FactClock {
  ruleKey: string
  status: ClockStatus
  currentDue: CivilDate
}

export interface FactContext {
  facts: ProjectFacts
  events: readonly FactEvent[]
  clocks: readonly FactClock[]
  switches: Readonly<Record<string, boolean>>
  today: CivilDate | null
  moveOn: CivilDate | null
}
