import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import { declaredAreas, parcelAreaOn } from '@/features/areas/parcelAreas'
import { parcelOfApplication } from '@/features/areas/pinArea'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { townToday } from '@/features/town/today'
import type { CaseFactContext } from './caseFacts'

export type ParcelAreaFacts = string

export function parcelAreaHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'parcelArea' }>,
): boolean {
  return ctx.area !== undefined && when.in.includes(ctx.area)
}

export async function parcelAreaFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<ParcelAreaFacts | undefined> {
  if (ref.kind !== 'application' || declaredAreas().length === 0) return undefined
  const [row] = await db
    .select({ areaKey: applications.areaKey })
    .from(applications)
    .where(eq(applications.id, ref.id))
  if (row === undefined) return undefined
  if (row.areaKey !== null) return row.areaKey
  const parcelId = await parcelOfApplication(db, ref.id)
  if (parcelId === null) return undefined
  return await parcelAreaOn(db, parcelId, await townToday(db, new Date(), signal))
}
