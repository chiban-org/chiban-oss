import type { Tx } from '@/db/client'
import { declareFinalApproval } from '@/features/appeals/projectFinality'
import type { Actor } from '@/features/auth/actor'
import { requiredBoardTypeFor } from '@/features/boards/boardFunctions'
import { planAppealDecisionDelivery } from '@/features/decisions/appealDelivery'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { ok, type Result } from '@/types/result'
import type { NodeRow } from './challengeNodes'
import type { AddNodeInput, AppealError } from './graph'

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

export function occurredBefore(input: { occurredOn: CivilDate }, parent: NodeRow): boolean {
  return compareCivil(input.occurredOn, parent.occurredOn as CivilDate) < 0
}
