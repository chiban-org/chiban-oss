import type { Db, Tx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { acceptsIssuanceAppeal, recordAppealAuthorizedByCaller } from '@/features/appeals/appeals'
import { linkedNodeFor, statusFor } from '@/features/appeals/decisionNodes'
import { parentStillThere } from '@/features/appeals/lockParent'
import { filingWindowDue } from '@/features/appeals/noticeWindow'
import { declareFinalApproval, type ProjectFinality } from '@/features/appeals/projectFinality'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requiredBoardTypeFor } from '@/features/boards/boardFunctions'
import { markClockMet, startClocksFor } from '@/features/clocks/startClocks'
import { planAppealDecisionDelivery } from '@/features/decisions/appealDelivery'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { AppealRoute, DecisionOutcome } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import {
  followedNodeId,
  hasCourtPetitionOn,
  isStayed,
  type NodeRow,
  resolvesParent,
  setNodeStatus,
} from './challengeNodes'
import type { AddNodeInput, AppealError } from './graph'
import { linkPetitionToMove } from './petitionLinks'

async function startWindowClocks(
  tx: Tx,
  step: { input: AddNodeInput; applicationId: string | null; linked: boolean },
  signal: AbortSignal,
): Promise<void> {
  const { input, applicationId, linked } = step
  if (applicationId === null) return
  if (input.kind === 'rehearing_outcome') {
    const denied = input.outcome === 'denied'
    if (linked && !denied) return
    await startClocksFor(tx, applicationId, 'rehearing_vote', input.occurredOn, signal, {
      outcome: denied ? 'rehearing_denied' : 'rehearing_granted',
    })
    return
  }
  if (input.kind === 'appeals_decision' && !linked && input.outcome !== undefined) {
    await startClocksFor(tx, applicationId, 'board_vote', input.occurredOn, signal, {
      outcome: input.outcome as DecisionOutcome,
    })
  }
}

async function maybeSuspendIssuedPermit(
  tx: Tx,
  step: { actor: Actor; parent: NodeRow; input: AddNodeInput },
  signal: AbortSignal,
  now: Date,
): Promise<Result<void, AppealError>> {
  const { actor, parent, input } = step
  if (parent.kind !== 'administrative_decision' || input.kind !== 'board_appeal')
    return ok(undefined)
  if (parent.applicationId === null) return ok(undefined)
  const app = await loadApplicationContext(tx, parent.applicationId, signal)
  if (app === null || !(await acceptsIssuanceAppeal(tx, app, signal))) return ok(undefined)
  return await recordAppealAuthorizedByCaller(
    tx,
    actor,
    {
      applicationId: parent.applicationId,
      filedOn: input.occurredOn,
      appellantName: input.appellantName ?? 'Appellant',
    },
    signal,
    undefined,
    now,
  )
}

export async function finishAppealDecision(
  tx: Tx,
  node: {
    actor: Actor
    nodeId: string | undefined
    applicationId: string | null
    linked: boolean
    input: AddNodeInput
    now: Date
  },
  signal: AbortSignal,
): Promise<Result<void, AppealError>> {
  const { input } = node
  if (input.kind !== 'appeals_decision' || node.nodeId === undefined) return ok(undefined)
  await planAppealDecisionDelivery(tx, node.nodeId, node.linked, input, signal)
  return await declareFinalApproval(
    tx,
    {
      declared: input.finalMunicipalApproval,
      applicationId: node.applicationId,
      outcome: input.outcome ?? null,
      votedOn: input.occurredOn,
      boardKind: requiredBoardTypeFor('appeals'),
      actorUserId: node.actor.userId,
      decisionId: null,
      appealNodeId: node.nodeId,
      now: node.now,
    },
    signal,
  )
}

async function untimelyFiling(
  tx: Tx,
  node: LegacyNode,
  clockApplicationId: string | null,
  signal: AbortSignal,
): Promise<boolean> {
  const { parent, input, route, finality } = node
  if (route.windowRuleKey === null) return false
  const due = await filingWindowDue(
    tx,
    parent,
    {
      appealApplicationId: input.applicationId ?? null,
      startsFromReceipt: route.windowStartsFrom === 'appellant_notice_receipt',
      clockApplicationId,
      ruleKey: route.windowRuleKey,
      finality,
    },
    signal,
  )
  if (clockApplicationId !== null) {
    await markClockMet(tx, clockApplicationId, route.windowRuleKey, input.occurredOn, signal)
  }
  return compareCivil(input.occurredOn, due) > 0
}

async function isDuplicatePetition(tx: Tx, kind: AddNodeInput['kind'], followedId: string) {
  return kind === 'court_petition' && (await hasCourtPetitionOn(tx, followedId))
}

export interface LegacyNode {
  actor: Actor
  parent: NodeRow
  input: AddNodeInput
  route: AppealRoute
  finality: ProjectFinality | null
}

async function addInTx(
  tx: Tx,
  node: LegacyNode,
  signal: AbortSignal,
  now: Date,
): Promise<Result<{ nodeId: string }, AppealError>> {
  const { actor, parent, input } = node
  await lockClosuresShared(tx)
  if (!(await parentStillThere(tx, parent))) return err('not_found')
  const suspended = await maybeSuspendIssuedPermit(tx, { actor, parent, input }, signal, now)
  if (!suspended.ok) return suspended
  const clockApplicationId = parent.applicationId
  const applicationId = input.applicationId ?? parent.applicationId
  const linkedPlanningNodeId = linkedNodeFor(parent, input)
  const followedId = followedNodeId(parent, input.kind)
  if (await isDuplicatePetition(tx, input.kind, followedId)) return err('duplicate_step')
  const untimely = await untimelyFiling(tx, node, clockApplicationId, signal)
  const [row] = await tx
    .insert(appealNodes)
    .values({
      kind: input.kind,
      applicationId,
      parentId: followedId,
      linkedPlanningNodeId,
      occurredOn: input.occurredOn,
      outcome: input.outcome ?? null,
      status: statusFor(input.kind, await isStayed(tx, parent, input.kind)),
      untimely,
      createdBy: actor.userId,
    })
    .returning({ id: appealNodes.id })
  if (resolvesParent(parent.kind, input.kind)) await setNodeStatus(tx, parent.id, 'resolved')
  await linkPetitionToMove(tx, {
    id: row?.id ?? '',
    kind: input.kind,
    parentId: followedId,
    applicationId,
    occurredOn: input.occurredOn,
  })
  const linked = linkedPlanningNodeId !== null
  await startWindowClocks(tx, { input, applicationId: clockApplicationId, linked }, signal)
  const finished = await finishAppealDecision(
    tx,
    { actor, nodeId: row?.id, applicationId, linked, input, now },
    signal,
  )
  if (!finished.ok) return finished
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'appeal.node.add',
      entityType: 'appeal_node',
      entityId: row?.id ?? '',
      after: { kind: input.kind, parentId: parent.id, occurredOn: input.occurredOn, untimely },
    },
    signal,
  )
  return ok({ nodeId: row?.id ?? '' })
}

export async function addGraphNode(
  db: Db,
  node: LegacyNode,
  signal: AbortSignal,
  now: Date,
): Promise<Result<{ nodeId: string }, AppealError>> {
  return await transactionResult<{ nodeId: string }, AppealError>(db, (tx) =>
    addInTx(tx, node, signal, now),
  )
}

export function occurredBefore(input: { occurredOn: CivilDate }, parent: NodeRow): boolean {
  return compareCivil(input.occurredOn, parent.occurredOn as CivilDate) < 0
}
