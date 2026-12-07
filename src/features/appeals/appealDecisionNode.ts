import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appeals } from '@/db/schema'
import type { EffectContext } from '@/features/lifecycle/effects/types'
import type { AppealNodeKind } from '@/features/packs/schema'
import {
  challengeNodeOf,
  latestNodeOf,
  resolvesParent,
  setNodeStatus,
  writeCaseNode,
} from './challengeNodes'
import { linkedNodeFor } from './decisionNodes'

export interface AppealDecisionNodeParams {
  kind: AppealNodeKind
  parent?: 'challenge_node'
  nodeOutcomes?: Record<string, string>
}

async function appealedApplicationOf(tx: Tx, appealId: string): Promise<string | null> {
  const [row] = await tx
    .select({ applicationId: appeals.applicationId })
    .from(appeals)
    .where(eq(appeals.id, appealId))
  return row?.applicationId ?? null
}

export async function writeAppealDecisionNode(
  tx: Tx,
  ctx: EffectContext,
  params: AppealDecisionNodeParams,
): Promise<void> {
  const appealId = ctx.case.id
  const parent =
    params.parent === 'challenge_node'
      ? await challengeNodeOf(tx, appealId)
      : await latestNodeOf(tx, appealId)
  const outcome = ctx.outcome === null ? null : (params.nodeOutcomes?.[ctx.outcome] ?? ctx.outcome)
  await writeCaseNode(
    tx,
    {
      kind: params.kind,
      appealId,
      applicationId: parent?.applicationId ?? (await appealedApplicationOf(tx, appealId)),
      parentId: parent?.id ?? null,
      linkedPlanningNodeId: parent === null ? null : linkedNodeFor(parent, { kind: params.kind }),
      occurredOn: ctx.effectiveOn,
      outcome,
      stayed: false,
      untimely: false,
      caseTransitionId: ctx.transitionId,
    },
    ctx.recordedBy,
    ctx.signal,
  )
  if (parent !== null && resolvesParent(parent.kind, params.kind)) {
    await setNodeStatus(tx, parent.id, 'resolved')
  }
}
