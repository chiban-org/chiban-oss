import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes, caseTransitions } from '@/db/schema'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

const PETITION_LINK = 'court_petition'

export async function linkPetitionToMove(
  tx: Tx,
  node: {
    id: string
    kind: string
    parentId: string
    applicationId: string | null
    occurredOn: CivilDate
  },
): Promise<void> {
  if (node.kind !== PETITION_LINK || node.applicationId === null) return
  if (!(loadPack().linkKinds ?? []).some((k) => k.key === PETITION_LINK)) return
  const [parent] = await tx
    .select({ transitionId: appealNodes.caseTransitionId })
    .from(appealNodes)
    .where(eq(appealNodes.id, node.parentId))
  if (parent?.transitionId == null) return
  const [move] = await tx
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, parent.transitionId))
  if (move === undefined) return
  await linkCases(tx, {
    linkKind: PETITION_LINK,
    from: { kind: 'appeal', id: node.id },
    to: { kind: 'application', id: node.applicationId },
    targetTransitionId: move.id,
    createdOn: node.occurredOn,
  })
}
