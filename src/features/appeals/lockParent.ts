import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { lockApplication } from '@/features/applications/lockApplication'

export async function parentStillThere(
  tx: Tx,
  parent: { id: string; applicationId: string | null },
): Promise<boolean> {
  if (parent.applicationId !== null) await lockApplication(tx, parent.applicationId)
  const [row] = await tx
    .select({ id: appealNodes.id, supersededAt: appealNodes.supersededAt })
    .from(appealNodes)
    .where(eq(appealNodes.id, parent.id))
    .for('key share')
  return row !== undefined && row.supersededAt === null
}
