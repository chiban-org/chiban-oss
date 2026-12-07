import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { AppealRoute } from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'
import type { CivilDate } from '@/types/civilDate'
import { type NodeRow, nodeById } from './challengeNodes'
import { parentStillThere } from './lockParent'
import type { AppealParent } from './openAppeal'

export interface LockedParent {
  case: CaseRef
  node: NodeRow | null
  occurredOn: CivilDate
  targetTransitionId: string | null
}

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
  }
  return parent
}

export async function lockedParent(
  tx: Tx,
  parent: AppealParent,
  route: AppealRoute,
): Promise<LockedParent | null> {
  if ('nodeId' in parent) return await lockedNode(tx, parent.nodeId, route)
  return null
}
