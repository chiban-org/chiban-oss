import { and, desc, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes, caseTransitions, clocks } from '@/db/schema'
import { requireDue } from '@/features/clocks/clockDue'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { AppealRoute } from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import { addDays, type CivilDate } from '@/types/civilDate'
import { type NodeRow, nodeById } from './challengeNodes'
import { parentStillThere } from './lockParent'
import type { AppealParent } from './openAppeal'

export interface LockedParent {
  case: CaseRef
  node: NodeRow | null
  occurredOn: CivilDate
  targetTransitionId: string | null
  windowStartsOn: CivilDate | null
}

const LATE_STATUSES = ['overdue', 'lapsed'] as const

async function lockedNode(tx: Tx, nodeId: string, route: AppealRoute) {
  const node = await nodeById(tx, nodeId)
  if (node === null || node.applicationId === null) return null
  if (routeFromNode(route) !== node.kind) return null
  if (!(await parentStillThere(tx, node))) return null
  const parent: LockedParent = {
    case: { kind: 'application', id: node.applicationId },
    node,
    occurredOn: node.occurredOn as CivilDate,
    targetTransitionId: node.caseTransitionId,
    windowStartsOn: null,
  }
  return parent
}

async function liveMove(tx: Tx, moveId: string, route: AppealRoute) {
  const [move] = await tx.select().from(caseTransitions).where(eq(caseTransitions.id, moveId))
  const from = route.from
  if (move === undefined || move.supersededAt !== null) return null
  if (!('transitions' in from) || !from.transitions.includes(move.transitionKey)) return null
  return move
}

async function lockedMove(tx: Tx, moveId: string, route: AppealRoute) {
  const seen = await liveMove(tx, moveId, route)
  if (seen === null) return null
  const ref: CaseRef = { kind: seen.caseKind, id: seen.caseId }
  if ((await lockCaseRow(tx, ref)) === null) return null
  const move = await liveMove(tx, moveId, route)
  if (move === null) return null
  const [node] = await tx
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.caseTransitionId, moveId))
    .for('key share')
  const parent: LockedParent = {
    case: ref,
    node: node ?? null,
    occurredOn: move.effectiveOn as CivilDate,
    targetTransitionId: move.id,
    windowStartsOn: null,
  }
  return parent
}

async function lockedOverdue(tx: Tx, ref: CaseRef, ruleKey: string, route: AppealRoute) {
  const from = route.from
  if (!('overdueClock' in from) || from.overdueClock !== ruleKey) return null
  if ((await lockCaseRow(tx, ref)) === null) return null
  const [clock] = await tx
    .select({ currentDue: clocks.currentDue })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, [...LATE_STATUSES]),
      ),
    )
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  if (clock === undefined) return null
  const opensOn = addDays(requireDue(clock), 1)
  const parent: LockedParent = {
    case: ref,
    node: null,
    occurredOn: opensOn,
    targetTransitionId: null,
    windowStartsOn: opensOn,
  }
  return parent
}

export async function lockedParent(
  tx: Tx,
  parent: AppealParent,
  route: AppealRoute,
): Promise<LockedParent | null> {
  if ('nodeId' in parent) return await lockedNode(tx, parent.nodeId, route)
  if ('moveId' in parent) return await lockedMove(tx, parent.moveId, route)
  return await lockedOverdue(tx, parent.case, parent.overdueClock, route)
}
