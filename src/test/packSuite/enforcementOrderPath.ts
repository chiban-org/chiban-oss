import type { Db } from '@/db/client'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import type { OrderProvisionKind } from '@/features/packs/schema'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  judgmentFor,
} from '@/test/enforcementFixtures'
import type { SuiteWorld } from '@/test/packSuite/world'

export interface EnforcementPathDrive {
  readonly db: Db
  readonly world: SuiteWorld
  readonly enforcement: EnforcementWorld
  readonly detail: (caseId: string) => Promise<CaseDetail>
}

export async function orderPath(
  { db, world, enforcement, detail }: EnforcementPathDrive,
  judgment: boolean,
  provisionKind: OrderProvisionKind,
): Promise<{ caseId: string; heading: string; documentId: string | null }> {
  const order = await issuedOrder(db, world.store, enforcement, { provisionKind })
  if (judgment) await judgmentFor(db, world.store, enforcement, order)
  else await completeService(db, world.store, enforcement, order, '2027-03-01')
  return {
    caseId: order.caseId,
    heading: 'Order',
    documentId: (await detail(order.caseId)).orders[0]?.row.documentId ?? null,
  }
}
