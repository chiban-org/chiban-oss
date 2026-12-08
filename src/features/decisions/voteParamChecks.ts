import { and, eq, gte, isNull, lte, or } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { boardMemberships, type DecisionVotes, users } from '@/db/schema'
import type { DecisionError } from '@/features/decisions/recordDecision'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import type { ApplicationMoveError } from '@/features/lifecycle/kinds/applicationMoves'
import { applicationPayload } from '@/features/lifecycle/kinds/applicationPayloads'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { takesMemberVotes } from '@/features/lifecycle/steps/bodyVoteParams'
import { memberVoteText, NON_SEAT_TITLES } from '@/features/lifecycle/steps/memberVoteLines'
import type { StepAction } from '@/features/lifecycle/steps/params'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { vocabularyMoveProblems } from '@/features/lifecycle/vocabulary'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export interface DecideVoteInput {
  applicationId: string
  outcome: string
  votedOn: CivilDate
  boardId: string | null
  decidedBy: DeciderRef | undefined
  payload: Record<string, unknown>
  members: DecisionVotes['members']
  now: Date
}

export interface DecideVote {
  payload: Record<string, unknown>
  decisionError(error: ApplicationMoveError): Promise<DecisionError>
}

function plainError(error: ApplicationMoveError): DecisionError {
  const mapped = transitionErrorOf(error)
  if (typeof mapped !== 'string') return mapped
  return mapped === 'forbidden' || mapped === 'not_found' ? mapped : 'invalid_state'
}

export async function decideTransitionOf(
  tx: DbOrTx,
  input: { applicationId: string; outcome?: string },
  signal: AbortSignal,
): Promise<LifecycleTransition | null> {
  const ref = { kind: 'application' as const, id: input.applicationId }
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const options = {
    ...(await caseTypeSettings(tx, ref, signal)),
    ...(input.outcome === undefined ? {} : { outcome: input.outcome }),
  }
  const first = resolvePurpose(lifecycle, row.state, 'decide', options)
  if (first.ok) return first.value
  if (first.error !== 'ambiguous_transition') return null
  const second = resolvePurpose(lifecycle, row.state, 'decide', { ...options, actor: 'official' })
  return second.ok ? second.value : null
}

interface SeatedMember {
  id: string
  userId: string
  title: string
  name: string
}

async function seatedRoster(tx: Tx, boardId: string, on: CivilDate): Promise<SeatedMember[]> {
  return await tx
    .select({
      id: boardMemberships.id,
      userId: boardMemberships.userId,
      title: boardMemberships.title,
      name: users.displayName,
    })
    .from(boardMemberships)
    .innerJoin(users, eq(users.id, boardMemberships.userId))
    .where(
      and(
        eq(boardMemberships.boardId, boardId),
        lte(boardMemberships.termStart, on),
        or(isNull(boardMemberships.termEnd), gte(boardMemberships.termEnd, on)),
      ),
    )
}

function seatCount(roster: readonly SeatedMember[]): number {
  return new Set(roster.filter((m) => !NON_SEAT_TITLES.includes(m.title)).map((m) => m.userId)).size
}

function nameKey(name: string): string {
  return name.trim().replaceAll(/\s+/g, ' ').toLowerCase()
}

function memberVotesOf(roster: readonly SeatedMember[], members: DecideVoteInput['members']) {
  const ids = new Map(roster.map((m) => [nameKey(m.name), m.id]))
  return memberVoteText(
    members.flatMap((m) => {
      const membershipId = ids.get(nameKey(m.name))
      return membershipId === undefined ? [] : [{ membershipId, vote: m.vote }]
    }),
  )
}

async function rosterFields(
  tx: Tx,
  params: StepAction,
  input: DecideVoteInput,
): Promise<Record<string, unknown>> {
  if (input.boardId === null) return {}
  const memberVotes = takesMemberVotes(params)
  if (params.bodySize !== true && !memberVotes) return {}
  const roster = await seatedRoster(tx, input.boardId, input.votedOn)
  return {
    ...(params.bodySize === true ? { body_size: seatCount(roster) } : {}),
    ...(memberVotes ? { member_votes: memberVotesOf(roster, input.members) } : {}),
  }
}

async function problemOf(
  tx: Tx,
  transition: LifecycleTransition,
  input: DecideVoteInput,
  signal: AbortSignal,
): Promise<string | null> {
  const def = STEP_TYPES[transition.action.type]
  const parsed = def.payloadSchema(transition.action).safeParse(
    applicationPayload(transition, {
      effectiveOn: input.votedOn,
      outcome: input.outcome,
      payload: input.payload,
    }),
  )
  if (!parsed.success) return null
  const payload = parsed.data as Record<string, unknown>
  const ref = { kind: 'application' as const, id: input.applicationId }
  const ctx = {
    case: ref,
    transition,
    effectiveOn: input.votedOn,
    signal,
    now: input.now,
    ...(input.decidedBy === undefined ? {} : { decidedBy: input.decidedBy }),
  }
  const problem = await def.problem?.(tx, ctx, payload)
  if (typeof problem === 'string') return problem
  const found = await vocabularyMoveProblems(
    tx,
    { case: ref, transition, payload, effectiveOn: input.votedOn, now: input.now },
    signal,
  )
  return found.find((p) => p.as === 'payload_invalid')?.code ?? null
}

export async function decideVote(
  tx: Tx,
  input: DecideVoteInput,
  signal: AbortSignal,
): Promise<DecideVote> {
  const transition = await decideTransitionOf(tx, input, signal)
  if (transition === null || transition.action.type !== 'body_vote') {
    return { payload: input.payload, decisionError: (error) => Promise.resolve(plainError(error)) }
  }
  const params = transition.action as StepAction
  const payload = { ...input.payload, ...(await rosterFields(tx, params, input)) }
  return {
    payload,
    decisionError: async (error) => {
      if (error !== 'payload_invalid') return plainError(error)
      const code = await problemOf(tx, transition, { ...input, payload }, signal)
      return code === null ? plainError(error) : { voteProblem: code }
    },
  }
}
