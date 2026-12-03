import { and, eq, notInArray, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { noticeItems, noticeProofSupersessions, noticeProofs, noticeSets } from '@/db/schema'

type ItemRow = typeof noticeItems.$inferSelect

function sameItem(from: ItemRow, to: ItemRow): boolean {
  if (from.requirementKey !== to.requirementKey || from.channel !== to.channel) return false
  if (from.recipientKey !== null || to.recipientKey !== null) {
    return from.recipientKey === to.recipientKey
  }
  return from.recipientName === to.recipientName
}

async function setHoldingItems(tx: Tx, setId: string): Promise<string> {
  const [row] = await tx
    .select({ inheritedFrom: noticeSets.inheritedFrom })
    .from(noticeSets)
    .where(eq(noticeSets.id, setId))
  if (row?.inheritedFrom == null) return setId
  return await setHoldingItems(tx, row.inheritedFrom)
}

export async function carryProofs(
  tx: Tx,
  input: {
    fromSetId: string
    toSetId: string
    actorUserId: string
    exceptChannels?: readonly string[]
  },
): Promise<number> {
  const fromItems = await tx
    .select()
    .from(noticeItems)
    .where(eq(noticeItems.setId, await setHoldingItems(tx, input.fromSetId)))
  const toItems = await tx.select().from(noticeItems).where(eq(noticeItems.setId, input.toSetId))
  let carried = 0
  for (const from of fromItems) {
    if (input.exceptChannels?.includes(from.channel) === true) continue
    const target = toItems.find((to) => sameItem(from, to))
    if (target === undefined) continue
    const live = await tx
      .select()
      .from(noticeProofs)
      .where(
        and(
          eq(noticeProofs.itemId, from.id),
          notInArray(
            noticeProofs.id,
            sql`(select ${noticeProofSupersessions.proofId} from ${noticeProofSupersessions})`,
          ),
        ),
      )
    for (const proof of live) {
      await tx.insert(noticeProofs).values({
        itemId: target.id,
        method: proof.method,
        reference: proof.reference,
        effectiveOn: proof.effectiveOn,
        documentId: proof.documentId,
        recordedBy: input.actorUserId,
      })
      carried += 1
    }
  }
  return carried
}
