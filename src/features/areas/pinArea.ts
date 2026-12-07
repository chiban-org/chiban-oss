import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, projects } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { areaAllows } from './intakeArea'
import { areaKindOf, declaredAreas, parcelAreaOn } from './parcelAreas'

export async function parcelOfApplication(
  db: DbOrTx,
  applicationId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ parcelId: projects.parcelId })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, applicationId))
  return row?.parcelId ?? null
}

export async function pinAreaAtFiling(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<Result<void, 'not_allowed_in_area'>> {
  if (ref.kind !== 'application' || declaredAreas().length === 0) return ok(undefined)
  const app = await loadApplicationContext(tx, ref.id, signal)
  const parcelId = await parcelOfApplication(tx, ref.id)
  if (app === null || parcelId === null) return ok(undefined)
  const areaKey = await parcelAreaOn(tx, parcelId, on)
  if (!areaAllows(areaKindOf(areaKey), app.typeBody.classification)) {
    return err('not_allowed_in_area')
  }
  await tx.update(applications).set({ areaKey }).where(eq(applications.id, ref.id))
  return ok(undefined)
}
