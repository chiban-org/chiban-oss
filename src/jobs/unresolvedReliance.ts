import type { Tx } from '@/db/client'
import { hasOpenReliance } from '@/features/lifecycle/links/reliance'

export async function hasUnresolvedReliance(tx: Tx, applicationId: string): Promise<boolean> {
  return await hasOpenReliance(tx, applicationId)
}
