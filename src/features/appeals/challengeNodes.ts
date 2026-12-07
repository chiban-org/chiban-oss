import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { AppealNodeKind } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { statusFor } from './decisionNodes'

export type NodeRow = typeof appealNodes.$inferSelect

export const CHALLENGE_NODE_KINDS: readonly AppealNodeKind[] = [
  'board_appeal',
  'rehearing_motion',
  'court_petition',
]

export function isChallengeKind(kind: AppealNodeKind): boolean {
  return CHALLENGE_NODE_KINDS.includes(kind)
}

export function followedNodeId(parent: NodeRow, kind: AppealNodeKind): string {
  const toPbDecision =
    kind === 'court_petition' &&
    parent.kind === 'rehearing_outcome' &&
    parent.linkedPlanningNodeId !== null
  return toPbDecision ? (parent.linkedPlanningNodeId ?? parent.id) : parent.id
}

export async function hasCourtPetitionOn(tx: DbOrTx, followedId: string): Promise<boolean> {
  const [existing] = await tx
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.parentId, followedId), eq(appealNodes.kind, 'court_petition')))
    .limit(1)
  return existing !== undefined
}

export async function isStayed(tx: DbOrTx, parent: NodeRow, kind: AppealNodeKind) {
  if (kind !== 'court_petition' || parent.kind !== 'planning_decision') return false
  const rows = await tx
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.linkedPlanningNodeId, parent.id), eq(appealNodes.status, 'open')))
    .limit(1)
  return rows.length > 0
}

export function resolvesParent(parentKind: AppealNodeKind, kind: AppealNodeKind): boolean {
  return (
    parentKind === 'rehearing_motion' ||
    (parentKind === 'board_appeal' && kind === 'appeals_decision')
  )
}

export async function nodeById(db: DbOrTx, id: string): Promise<NodeRow | null> {
  const [row] = await db.select().from(appealNodes).where(eq(appealNodes.id, id))
  return row ?? null
}

export async function challengeNodeOf(db: DbOrTx, appealId: string): Promise<NodeRow | null> {
  const [row] = await db
    .select()
    .from(appealNodes)
    .where(
      and(eq(appealNodes.appealId, appealId), inArray(appealNodes.kind, [...CHALLENGE_NODE_KINDS])),
    )
    .orderBy(asc(appealNodes.createdAt))
    .limit(1)
  return row ?? null
}

export async function latestNodeOf(db: DbOrTx, appealId: string): Promise<NodeRow | null> {
  const [row] = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.appealId, appealId))
    .orderBy(desc(appealNodes.createdAt), desc(appealNodes.occurredOn))
    .limit(1)
  return row ?? null
}

export interface CaseNodeInput {
  kind: AppealNodeKind
  appealId: string
  applicationId: string | null
  parentId: string | null
  linkedPlanningNodeId: string | null
  occurredOn: CivilDate
  outcome: string | null
  stayed: boolean
  untimely: boolean
  caseTransitionId: string
}

export async function writeCaseNode(
  tx: Tx,
  input: CaseNodeInput,
  by: AnyActor,
  signal: AbortSignal,
): Promise<string> {
  const [row] = await tx
    .insert(appealNodes)
    .values({
      kind: input.kind,
      applicationId: input.applicationId,
      parentId: input.parentId,
      linkedPlanningNodeId: input.linkedPlanningNodeId,
      occurredOn: input.occurredOn,
      outcome: input.outcome,
      status: statusFor(input.kind, input.stayed),
      untimely: input.untimely,
      caseTransitionId: input.caseTransitionId,
      appealId: input.appealId,
      createdBy: by.kind === 'system' ? null : by.userId,
    })
    .returning({ id: appealNodes.id })
  const nodeId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: toAuditActor(by),
      action: 'appeal.node.add',
      entityType: 'appeal_node',
      entityId: nodeId,
      after: {
        kind: input.kind,
        parentId: input.parentId,
        occurredOn: input.occurredOn,
        untimely: input.untimely,
      },
    },
    signal,
  )
  return nodeId
}

export async function setNodeStatus(
  tx: Tx,
  nodeId: string,
  status: 'resolved' | 'withdrawn',
): Promise<void> {
  await tx.update(appealNodes).set({ status }).where(eq(appealNodes.id, nodeId))
}
