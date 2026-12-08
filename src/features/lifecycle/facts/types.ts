import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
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
  instanceKey?: string | null
}

export interface FactClock {
  ruleKey: string
  status: ClockStatus
  currentDue: CivilDate | null
}

export interface FactLink {
  kind: string
  direction: 'incoming' | 'outgoing'
  endedOn: CivilDate | null
  targetTransition: string | null
  otherState: string | null
  otherCategory: StateCategory | null
  otherEvents: readonly string[]
}

export interface FactHold {
  kind: string
}

export interface FactContext {
  facts: ProjectFacts
  events: readonly FactEvent[]
  clocks: readonly FactClock[]
  switches: Readonly<Record<string, boolean>>
  today: CivilDate | null
  moveOn: CivilDate | null
  links: readonly FactLink[]
  holds: readonly FactHold[]
}
