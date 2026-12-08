import type { Tx } from '@/db/client'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { ClockStatus } from '@/features/lifecycle/facts/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export interface ClockChange {
  clock: ClockRow
  from: ClockStatus | null
  to: ClockStatus
  on: CivilDate
}

export interface VocabularyMove {
  case: CaseRef
  transition: LifecycleTransition
  payload: Readonly<Record<string, unknown>> | null
  effectiveOn: CivilDate
  now: Date
}

export interface VocabularyProblem {
  code: string
  as: 'payload_invalid' | 'condition_unmet'
}

export type ProblemCopy = Readonly<Record<string, string | ((detail: string) => string)>>

export type VocabularyAnswers = Readonly<Record<string, boolean>>

export interface VocabularySweep {
  cases(tx: Tx, today: CivilDate): Promise<CaseRef[]>
  sweepCase(tx: Tx, ref: CaseRef, today: CivilDate, signal: AbortSignal): Promise<void>
}
