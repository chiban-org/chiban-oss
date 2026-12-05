import type { AnyActor } from '@/features/audit/actorRef'
import type { FormField } from '@/features/forms/formSchema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StepTypeKey } from '@/features/lifecycle/steps/params'
import type { CivilDate } from '@/types/civilDate'

export const RESERVED_ACTORS = [
  'operation_of_law',
  'applicant',
  'town_clerk',
  'state_agency',
  'official',
  'court',
  'third_party_reviewer',
  'third_party_inspector',
  'other_local_government',
] as const

export type ReservedActor = (typeof RESERVED_ACTORS)[number]

export type DeciderRef =
  | { kind: 'person'; userId: string }
  | { kind: 'body'; boardId: string }
  | { kind: 'reserved'; actor: ReservedActor }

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
  failures: string[]
}
