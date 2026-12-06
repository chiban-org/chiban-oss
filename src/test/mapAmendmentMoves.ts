import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { DecisionCondition } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { boardIdOf } from '@/features/boards/townBoards'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError, MoveRecord } from '@/features/lifecycle/runner/types'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema'
import { RESERVED_ACTORS, type ReservedActor } from '@/features/packs/schema/lifecycle'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { landBoardMeetingOn } from '@/test/mapAmendmentMeetings'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'

const signal = new AbortController().signal
const at = (date: string) => new Date(`${date}T16:00:00Z`)

export interface CaseMove {
  applicationId: string
  transitionKey: string
  effectiveOn: CivilDate
  payload: Record<string, unknown>
}

async function deciderFor(db: Db, actor: Actor, transition: LifecycleTransition) {
  const first = transition.actors[0] ?? 'official'
  if (first === 'official') return { kind: 'person', userId: actor.userId } as DeciderRef
  if ((RESERVED_ACTORS as readonly string[]).includes(first)) {
    return { kind: 'reserved', actor: first as ReservedActor } as DeciderRef
  }
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  const board = transition.actors.find((a) => !roles.includes(a))
  if (board === undefined) return { kind: 'person', userId: actor.userId } as DeciderRef
  return { kind: 'body', boardId: await boardIdOf(db, board) } as DeciderRef
}

export async function moveCase(
  db: Db,
  actor: Actor,
  input: CaseMove,
  now: Date = at(input.effectiveOn),
): Promise<Result<MoveRecord, MoveError>> {
  const ref = { kind: 'application', id: input.applicationId } as const
  const row = await loadCaseRow(db, ref)
  const transition = loadPack()
    .lifecycles?.find((l) => l.key === row?.lifecycleKey && l.version === row.lifecycleVersion)
    ?.transitions.find((t) => t.key === input.transitionKey)
  if (row === null || transition === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no transition ${input.transitionKey}`)
  }
  const dateKey = STEP_TYPES[transition.action.type].dateKey
  const decidedBy = await deciderFor(db, actor, transition)
  return await db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey: input.transitionKey,
        expectedRowVersion: row.rowVersion,
        payload: { [dateKey]: input.effectiveOn, ...input.payload },
        effectiveOn: input.effectiveOn,
        decidedBy,
        recordedBy: actor,
      },
      signal,
      now,
    ),
  )
}

export function conditionLines(conditions: readonly DecisionCondition[]): string {
  return conditions.map((c) => c.text).join('\n')
}

export interface VoteInput {
  outcome?: 'approved' | 'approved_with_conditions' | 'denied'
  votedOn?: string
  now?: Date
  conditions?: DecisionCondition[]
  [key: string]: unknown
}

const COUNTS = { votes_for: 4, votes_against: 2, votes_abstain: 0, votes_recused: 0 }

function outcomeOf(input: VoteInput): 'approved' | 'approved_with_conditions' | 'denied' {
  if (input.outcome !== undefined) return input.outcome
  return (input.conditions ?? []).length > 0 ? 'approved_with_conditions' : 'approved'
}

function extras(input: VoteInput): Record<string, unknown> {
  const { outcome, votedOn, now, conditions, ...rest } = input
  void outcome
  void votedOn
  void now
  void conditions
  return rest
}

function conditionsPayload(input: VoteInput): Record<string, unknown> {
  const lines = conditionLines(input.conditions ?? [])
  return lines === '' ? {} : { conditions: lines }
}

export async function recommendMove(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  hearingId: string,
  input: VoteInput = {},
): Promise<Result<MoveRecord, MoveError>> {
  const outcome = outcomeOf(input)
  const votedOn = input.votedOn ?? '2027-03-10'
  const meeting =
    input.votedOn === undefined ? {} : { meeting_id: await landBoardMeetingOn(db, world, votedOn) }
  return await moveCase(
    db,
    world.staff,
    {
      applicationId,
      transitionKey: 'recommend',
      effectiveOn: votedOn as CivilDate,
      payload: {
        outcome,
        motion: 'Motion to recommend.',
        ...COUNTS,
        findings: 'Findings.',
        evidence_summary: 'Evidence.',
        hearing_id: hearingId,
        ...meeting,
        ...(outcome === 'denied' ? {} : { plan_finding: 'agrees_with_plan' }),
        ...conditionsPayload(input),
        ...extras(input),
      },
    },
    input.now ?? at(votedOn),
  )
}

export async function tieVote(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  hearingId: string,
  votedOn: string,
  meetingId?: string,
  overrides: Record<string, unknown> = {},
): Promise<Result<MoveRecord, MoveError>> {
  return await moveCase(db, world.staff, {
    applicationId,
    transitionKey: 'record_tie',
    effectiveOn: votedOn as CivilDate,
    payload: {
      outcome: 'tie',
      motion: 'Motion to recommend.',
      votes_for: 3,
      votes_against: 3,
      votes_abstain: 0,
      votes_recused: 0,
      hearing_id: hearingId,
      ...(meetingId === undefined ? {} : { meeting_id: meetingId }),
      ...overrides,
    },
  })
}

export async function forward(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  lapsedOn: string,
  now: Date = at(lapsedOn),
): Promise<Result<MoveRecord, MoveError>> {
  return await moveCase(
    db,
    world.staff,
    {
      applicationId,
      transitionKey: 'forward',
      effectiveOn: lapsedOn as CivilDate,
      payload: {},
    },
    now,
  )
}

export async function transmitOn(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  sentOn: string,
  key: 'transmit' | 'transmit_late' = 'transmit',
  now: Date = at(sentOn),
): Promise<Result<MoveRecord, MoveError>> {
  return await moveCase(
    db,
    world.staff,
    {
      applicationId,
      transitionKey: key,
      effectiveOn: sentOn as CivilDate,
      payload: { recipient: 'Vellmora Council' },
    },
    now,
  )
}

export async function adopt(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  input: VoteInput & { key?: 'final_action' | 'final_action_late' } = {},
): Promise<Result<MoveRecord, MoveError>> {
  const votedOn = input.votedOn ?? '2027-05-20'
  const { key, ...rest } = input
  return await moveCase(
    db,
    world.staff,
    {
      applicationId,
      transitionKey: key ?? 'final_action',
      effectiveOn: votedOn as CivilDate,
      payload: {
        outcome: outcomeOf(input),
        motion: 'Motion to act.',
        votes_for: 5,
        votes_against: 1,
        votes_abstain: 0,
        votes_recused: 0,
        body_size: 7,
        basis: 'adopted_recommendation',
        findings: '',
        ...conditionsPayload(input),
        ...extras(rest),
      },
    },
    input.now ?? at(votedOn),
  )
}

export async function lateDenial(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  votedOn: string,
  now: Date,
  overrides: Record<string, unknown> = {},
): Promise<Result<MoveRecord, MoveError>> {
  return await adopt(db, world, applicationId, {
    key: 'final_action_late',
    outcome: 'denied',
    votedOn,
    now,
    votes_for: 4,
    votes_against: 3,
    findings: 'Traffic.',
    basis: 'commission_record',
    ...overrides,
  })
}

export async function requestReview(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  requestedOn: string,
  now: Date = at(requestedOn),
  key: 'request_review' | 'request_review_late' = 'request_review',
  extra: Record<string, unknown> = {},
): Promise<Result<MoveRecord, MoveError>> {
  return await moveCase(
    db,
    world.staff,
    {
      applicationId,
      transitionKey: key,
      effectiveOn: requestedOn as CivilDate,
      payload: {
        requested_by: 'aggrieved_person',
        requester_name: 'Rowan Hale',
        status: 'certified',
        ...extra,
      },
    },
    now,
  )
}
