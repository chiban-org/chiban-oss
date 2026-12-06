import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { inspections } from '@/db/schema'
import {
  type LockedApplicationState,
  lockApplicationState,
} from '@/features/lifecycle/applicationStanding'

export interface LockedInspection {
  inspection: typeof inspections.$inferSelect
  app: LockedApplicationState | null
}

export async function lockInspectionAfterApplication(
  tx: Tx,
  inspectionId: string,
): Promise<LockedInspection | null> {
  const [owner] = await tx
    .select({ applicationId: inspections.applicationId })
    .from(inspections)
    .where(eq(inspections.id, inspectionId))
  if (owner === undefined) return null
  const app = await lockApplicationState(tx, owner.applicationId)
  const [inspection] = await tx
    .select()
    .from(inspections)
    .where(eq(inspections.id, inspectionId))
    .for('update')
  return inspection === undefined ? null : { inspection, app }
}
