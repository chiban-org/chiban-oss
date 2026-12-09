import type { DbOrTx } from '@/db/client'
import type { CivilDate } from '@/types/civilDate'
import { areaKindOf, declaredAreas, parcelAreaOn } from './parcelAreas'

export interface EnforcementArea {
  areaKey: string | null
  barred: boolean
}

export async function enforcementAreaOf(
  db: DbOrTx,
  parcelId: string | null,
  on: CivilDate,
): Promise<EnforcementArea> {
  if (parcelId === null || declaredAreas().length === 0) return { areaKey: null, barred: false }
  const areaKey = await parcelAreaOn(db, parcelId, on)
  const kind = areaKindOf(areaKey)
  return { areaKey, barred: kind !== undefined && !kind.caseKinds.includes('enforcement_case') }
}
