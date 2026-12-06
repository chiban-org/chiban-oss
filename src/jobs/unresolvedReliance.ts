import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { relianceLinks } from '@/db/schema'

export async function hasUnresolvedReliance(tx: Tx, applicationId: string): Promise<boolean> {
  const [open] = await tx
    .select({ id: relianceLinks.planningApplicationId })
    .from(relianceLinks)
    .where(
      and(eq(relianceLinks.varianceApplicationId, applicationId), isNull(relianceLinks.resolvedOn)),
    )
    .limit(1)
  return open !== undefined
}
