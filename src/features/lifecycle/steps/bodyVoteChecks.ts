import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions, legislativeHearings } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { requireDue } from '@/features/clocks/clockDue'
import {
  decidingBoardId,
  disqualifiedSeatedCountOn,
} from '@/features/lifecycle/disqualifications/seatedCount'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import {
  type FactCondition,
  flattenConditions,
  type OnlyWhen,
} from '@/features/packs/schema/factConditions'
import type { CivilDate } from '@/types/civilDate'
import {
  classifyAgainst,
  conditionsOf,
  NO_PRIOR_OUTCOME,
  type PriorVote,
  votingProblem,
} from './bodyVoteRules'
import { checkVenue } from './bodyVoteVenue'
import type { StepAction } from './params'
import type { StepCtx } from './types'
import { childDirectedVoteProblem } from './vocabulary/childDirected'

const TIE_OUTCOME = 'tie'

function live() {
  return [isNull(caseTransitions.supersededBy), isNull(caseTransitions.supersededAt)]
}

async function priorOf(tx: Tx, ctx: StepCtx): Promise<PriorVote | null> {
  const against =
    ((ctx.transition.action as StepAction).overrideAgainst as string[] | undefined) ?? []
  if (against.length === 0) return null
  const base = [
    eq(caseTransitions.caseKind, ctx.case.kind),
    eq(caseTransitions.caseId, ctx.case.id),
  ]
  const [recommended] = await tx
    .select()
    .from(caseTransitions)
    .where(and(...base, inArray(caseTransitions.transitionKey, against), ...live()))
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  if (recommended !== undefined) {
    const payload = recommended.payload as Record<string, unknown>
    return {
      outcome: recommended.outcome ?? '',
      conditions: conditionsOf(payload.conditions),
      noneReason: null,
    }
  }
  const [tie] = await tx
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(and(...base, eq(caseTransitions.outcome, TIE_OUTCOME), ...live()))
    .limit(1)
  return {
    outcome: NO_PRIOR_OUTCOME,
    conditions: [],
    noneReason: tie === undefined ? 'lapsed' : 'tie_unbroken',
  }
}

async function heldOwnHearing(tx: Tx, ctx: StepCtx, payload: Record<string, unknown>) {
  const params = ctx.transition.action as StepAction
  const basis = params.basis as { heldHearingChoice?: string } | undefined
  if (basis?.heldHearingChoice === undefined || payload.basis !== basis.heldHearingChoice)
    return true
  if (typeof payload.legislative_hearing_id !== 'string') return false
  const [hearing] = await tx
    .select()
    .from(legislativeHearings)
    .where(
      and(
        eq(legislativeHearings.id, payload.legislative_hearing_id),
        eq(legislativeHearings.applicationId, ctx.case.id),
      ),
    )
  return (
    hearing !== undefined &&
    hearing.status === 'held' &&
    hearing.heldOn !== null &&
    hearing.heldOn <= String(payload.voted_on)
  )
}

async function votingBoardId(tx: Tx, ctx: StepCtx): Promise<string | null> {
  if (ctx.decidedBy?.kind === 'body') return ctx.decidedBy.boardId
  return await decidingBoardId(tx, ctx.transition, ctx.signal, ctx.decidedBy)
}

export async function bodyVoteProblem(
  tx: Tx,
  ctx: StepCtx,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const params = ctx.transition.action as StepAction
  const prior = await priorOf(tx, ctx)
  const kind = classifyAgainst(prior, {
    outcome: String(payload.outcome),
    conditions: conditionsOf(payload.conditions),
  })
  const facts = {
    ...(await loadFactContext(tx, ctx.case, ctx.signal, {}, ctx.now)),
    moveOn: ctx.effectiveOn,
  }
  const disqualified =
    params.denominator === 'eligible'
      ? await disqualifiedSeatedCountOn(tx, ctx.case, await votingBoardId(tx, ctx), ctx.effectiveOn)
      : 0
  const problem = votingProblem(
    params,
    payload,
    kind,
    (when: OnlyWhen) => evaluateCondition(facts, when),
    disqualified,
  )
  if (problem !== null) return problem
  const directed = await childDirectedVoteProblem(tx, ctx.case, params, payload)
  if (directed !== null) return directed
  if (params.venue === 'held_hearing') {
    const app = await loadApplicationContext(tx, ctx.case.id, ctx.signal)
    if (app === null) return 'not_found'
    const venue = await checkVenue(
      tx,
      app,
      {
        hearing_id: String(payload.hearing_id),
        ...(typeof payload.meeting_id === 'string' ? { meeting_id: payload.meeting_id } : {}),
      },
      ctx.effectiveOn,
      ctx.signal,
    )
    if (!venue.ok) return venue.error
  }
  return (await heldOwnHearing(tx, ctx, payload)) ? null : 'own_hearing_missing'
}

async function lateVote(
  tx: Tx,
  ctx: StepCtx,
  payload: Record<string, unknown>,
  forwarded: boolean,
) {
  if (!forwarded) return false
  const deadline = flattenConditions(ctx.transition.when).find(
    (c): c is Extract<FactCondition, { fact: 'clockDeadline' }> => c.fact === 'clockDeadline',
  )
  if (deadline === undefined) return false
  const clock = (await clocksForCase(tx, ctx.case))
    .filter((c) => c.ruleKey === deadline.clock)
    .at(-1)
  return clock !== undefined && (payload.voted_on as CivilDate) > requireDue(clock)
}

export async function bodyVoteDerive(
  tx: Tx,
  ctx: StepCtx,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const prior = await priorOf(tx, ctx)
  const kind = classifyAgainst(prior, {
    outcome: String(payload.outcome),
    conditions: conditionsOf(payload.conditions),
  })
  return {
    ...payload,
    vote_override: kind.override,
    vote_tie_adoption: kind.tieAdoption,
    vote_late: await lateVote(tx, ctx, payload, prior?.outcome === NO_PRIOR_OUTCOME),
  }
}
