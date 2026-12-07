import type { Db, Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { MoveError } from '@/features/lifecycle/runner/types'
import type { AppealNodeKind, AppealRoute } from '@/features/packs/schema'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { finishAppealDecision, occurredBefore } from './appealNodes'
import { recordAppealOutcome } from './appealOutcomeMove'
import type { AppealVoteError, NodeVotes } from './appealVotes'
import { isChallengeKind, type NodeRow, nodeById } from './challengeNodes'
import { writeAppealRecordAudit } from './issuanceAppeal'
import { type AppealParent, openAppeal } from './openAppeal'
import { acceptsAppealOnCases } from './permitAcceptance'
import { chooseRoute, nodeRouteParent } from './routes'
import { finalityForRoute, waitsForFinality } from './routeWindow'

export type AppealError =
  | 'forbidden'
  | 'not_found'
  | 'route_not_allowed'
  | 'not_issued'
  | 'wrong_outcome'
  | 'future_date'
  | 'before_parent'
  | 'duplicate_step'
  | 'not_final'
  | 'already_final'
  | 'before_reinstatement'
  | 'filed_during_hold'
  | 'hold_refuses_appeal'
  | AppealVoteError
  | MoveError

export interface AddNodeInput {
  parentId: string
  kind: AppealNodeKind
  occurredOn: CivilDate
  applicationId?: string
  outcome?: string
  linkedComponent?: boolean
  appellantName?: string
  finalMunicipalApproval?: boolean
  votes?: NodeVotes
}

interface NodeStep {
  db: Db
  actor: Actor
  parent: NodeRow
  input: AddNodeInput
}

function outcomeProblem(input: AddNodeInput): AppealError | null {
  const known = input.outcome === 'denied' || input.outcome === 'granted'
  return input.kind === 'rehearing_outcome' && !known ? 'wrong_outcome' : null
}

async function onAppealCase(
  step: NodeStep,
  appealId: string,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<{ nodeId: string }, AppealError>> {
  const { db, actor, parent, input } = step
  if (occurredBefore(input, parent)) return err('before_parent')
  const problem = outcomeProblem(input)
  if (problem !== null) return err(problem)
  return await transactionResult<{ nodeId: string }, AppealError>(db, async (tx) => {
    const recorded = await recordAppealOutcome(tx, actor, { appealId, input }, run)
    if (!recorded.ok) return recorded
    const finished = await finishAppealDecision(
      tx,
      {
        actor,
        nodeId: recorded.value.nodeId,
        applicationId: parent.applicationId,
        linked: parent.linkedPlanningNodeId !== null,
        input,
        now: run.now,
      },
      run.signal,
    )
    return finished.ok ? recorded : finished
  })
}

function appealParentOf(parent: NodeRow, route: AppealRoute): AppealParent {
  const moveId = parent.caseTransitionId
  return 'transitions' in route.from && moveId !== null ? { moveId } : { nodeId: parent.id }
}

async function appealedPermit(tx: Tx, step: NodeStep, signal: AbortSignal) {
  const { parent, input } = step
  if (parent.kind !== 'administrative_decision' || input.kind !== 'board_appeal') return null
  if (parent.applicationId === null) return null
  const app = await loadApplicationContext(tx, parent.applicationId, signal)
  return app !== null && (await acceptsAppealOnCases(tx, app)) ? app.id : null
}

async function openOnRoute(
  step: NodeStep,
  route: AppealRoute,
  run: { signal: AbortSignal; now: Date },
): Promise<Result<{ nodeId: string }, AppealError>> {
  const { db, actor, parent, input } = step
  const heardAs =
    input.applicationId !== undefined && input.applicationId !== parent.applicationId
      ? { heardAsApplicationId: input.applicationId }
      : {}
  const appellantName = input.appellantName ?? 'Appellant'
  return await transactionResult<{ nodeId: string }, AppealError>(db, async (tx) => {
    const permit = await appealedPermit(tx, step, run.signal)
    const opened = await openAppeal(
      tx,
      actor,
      {
        routeKey: route.key,
        parent: appealParentOf(parent, route),
        filedOn: input.occurredOn,
        appellantName,
        linkedComponent: input.linkedComponent === true,
        ...heardAs,
      },
      run.signal,
      run.now,
    )
    if (!opened.ok) return opened
    if (permit !== null) {
      const filing = { applicationId: permit, filedOn: input.occurredOn, appellantName }
      await writeAppealRecordAudit(tx, actor, filing, run.signal)
    }
    return ok({ nodeId: opened.value.nodeId ?? '' })
  })
}

export async function addAppealNode(
  db: Db,
  actor: Actor,
  input: AddNodeInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ nodeId: string }, AppealError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.occurredOn, now, signal)) return err('future_date')
  const parent = await nodeById(db, input.parentId)
  if (parent === null || parent.supersededAt !== null) return err('not_found')
  const step = { db, actor, parent, input }
  if (parent.appealId !== null && !isChallengeKind(input.kind)) {
    return await onAppealCase(step, parent.appealId, { signal, now })
  }
  const finality = await finalityForRoute(db, parent, input.kind, signal)
  const route = await chooseRoute(
    db,
    await nodeRouteParent(db, parent),
    { node: input.kind, row: parent, linkedComponent: input.linkedComponent, finality },
    signal,
  )
  if (!route.ok) return route
  if (waitsForFinality(parent, input, route.value, finality)) return err('not_final')
  if (occurredBefore(input, parent)) return err('before_parent')
  const problem = outcomeProblem(input)
  if (problem !== null) return err(problem)
  return await openOnRoute(step, route.value, { signal, now })
}
