import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes, boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { AppealNodeKind, LifecycleTransition } from '@/features/packs/schema'
import { RESERVED_ACTORS, type ReservedActor } from '@/features/packs/schema/lifecycle'
import { err, ok, type Result } from '@/types/result'
import { appealVoteProblem, isCountedVote, votePayload } from './appealVotes'
import type { AddNodeInput, AppealError } from './graph'

function writesKind(t: LifecycleTransition, kind: AppealNodeKind): boolean {
  return (t.effects ?? []).some((e) => e.type === 'add_decision_node' && e.kind === kind)
}

function leavesFrom(t: LifecycleTransition, state: string): boolean {
  return Array.isArray(t.from) ? t.from.includes(state) : t.from === state
}

export function moveOutcome(t: LifecycleTransition, given: string | undefined): string | null {
  const outcomes = STEP_TYPES[t.action.type].outcomes(t.action) ?? []
  if (given === undefined) return outcomes.length === 1 ? (outcomes[0] ?? null) : null
  if (outcomes.includes(given)) return given
  const effect = (t.effects ?? []).find((e) => e.type === 'add_decision_node')
  const mapped = Object.entries((effect?.nodeOutcomes ?? {}) as Record<string, string>)
  return mapped.find(([, node]) => node === given)?.[0] ?? null
}

async function deciderFor(tx: Tx, actor: Actor, t: LifecycleTransition): Promise<DeciderRef> {
  const [board] = await tx
    .select({ id: boards.id })
    .from(boards)
    .where(and(inArray(boards.kind, [...t.actors]), isNull(boards.archivedAt)))
    .limit(1)
  if (board !== undefined) return { kind: 'body', boardId: board.id }
  const reserved = t.actors.find((a): a is ReservedActor =>
    (RESERVED_ACTORS as readonly string[]).includes(a),
  )
  if (reserved !== undefined && reserved !== 'official')
    return { kind: 'reserved', actor: reserved }
  return { kind: 'person', userId: actor.userId }
}

function payloadFor(
  t: LifecycleTransition,
  input: AddNodeInput,
  outcome: string,
): Result<Record<string, unknown>, AppealError> {
  const def = STEP_TYPES[t.action.type]
  const counted = isCountedVote(t)
  if (counted && input.votes === undefined) return err('votes_required')
  const payload = {
    [def.dateKey]: input.occurredOn,
    outcome,
    ...(t.action.type === 'body_vote' ? { motion: t.label } : {}),
    ...(counted && input.votes !== undefined ? votePayload(input.votes) : {}),
  }
  const problem = counted ? appealVoteProblem(t, payload) : null
  return problem === null ? ok(payload) : err(problem)
}

export async function recordAppealOutcome(
  tx: Tx,
  actor: Actor,
  step: { appealId: string; input: AddNodeInput },
  run: { signal: AbortSignal; now: Date },
): Promise<Result<{ nodeId: string }, AppealError>> {
  await lockClosuresShared(tx)
  const ref: CaseRef = { kind: 'appeal', id: step.appealId }
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('not_found')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const t = lifecycle.transitions.find(
    (c) => leavesFrom(c, row.state) && writesKind(c, step.input.kind),
  )
  if (t === undefined) return err('route_not_allowed')
  const outcome = moveOutcome(t, step.input.outcome)
  if (outcome === null) return err('wrong_outcome')
  const payload = payloadFor(t, step.input, outcome)
  if (!payload.ok) return payload
  const moved = await runMove(
    tx,
    {
      case: ref,
      transitionKey: t.key,
      expectedRowVersion: row.rowVersion,
      payload: payload.value,
      effectiveOn: step.input.occurredOn,
      decidedBy: await deciderFor(tx, actor, t),
      recordedBy: actor,
    },
    run.signal,
    run.now,
  )
  if (!moved.ok) return err(moved.error)
  const [node] = await tx
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(eq(appealNodes.caseTransitionId, moved.value.transitionId))
  return ok({ nodeId: node?.id ?? '' })
}
