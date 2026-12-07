import type { AnyActor } from '@/features/audit/actorRef'
import type { FormField } from '@/features/forms/formSchema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StepTypeKey } from '@/features/lifecycle/steps/params'
import type { ReservedActor } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export type DeciderRef =
  | { kind: 'person'; userId: string }
  | { kind: 'body'; boardId: string }
  | { kind: 'reserved'; actor: ReservedActor }
  | { kind: 'slot'; slot: string; bindingId: string }

export interface MoveVia {
  kind: 'child_effect'
  child: CaseRef
  childTransitionId: string
  linkId: string
}

export interface MoveInput {
  case: CaseRef
  transitionKey: string
  expectedRowVersion: number
  payload: unknown
  effectiveOn: CivilDate
  decidedBy: DeciderRef
  recordedBy: AnyActor
  via?: MoveVia
  kindInput?: unknown
}

export const MOVE_ERRORS = [
  'forbidden',
  'invalid_transition',
  'stale_version',
  'condition_unmet',
  'payload_invalid',
  'blocked_by_hold',
  'switch_off',
  'effect_failed',
  'date_out_of_range',
] as const

export type MoveError = (typeof MOVE_ERRORS)[number]

export const CASE_EVENT_SOURCES = ['reserved', 'transition', 'derived', 'link', 'town'] as const
export type CaseEventSource = (typeof CASE_EVENT_SOURCES)[number]

export interface MoveRecord {
  transitionId: string
  fromState: string
  toState: string | null
  outcome: string | null
  rowVersion: number
  events: readonly { key: string; seq: number }[]
}

export interface AvailableMove {
  transitionKey: string
  label: string
  stepType: StepTypeKey
  outcomes: readonly string[] | null
  fields: FormField[]
  dateKey: string
  earliestOn: CivilDate | null
  latestOn: CivilDate
  conditional: boolean
}

export interface SweepResult {
  fired: string[]
  noOutcome: string[]
  feesDeferred: string[]
  failures: string[]
}
