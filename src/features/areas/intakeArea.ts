import type { DbOrTx } from '@/db/client'
import type { AreaKind } from '@/features/packs/schema/areas'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { areaKindOf, declaredAreas, parcelAreaOn } from './parcelAreas'

export function areaAllows(
  area: AreaKind | undefined,
  classification: string | undefined,
): boolean {
  if (area === undefined) return true
  if (!area.caseKinds.includes('application')) return false
  if (area.classifications === undefined) return true
  return classification !== undefined && area.classifications.includes(classification)
}

export async function areaOfParcel(
  db: DbOrTx,
  parcelId: string,
  on: CivilDate,
): Promise<string | null> {
  return declaredAreas().length === 0 ? null : await parcelAreaOn(db, parcelId, on)
}

export async function typesAllowedOnParcel<T extends { classification?: string | undefined }>(
  db: DbOrTx,
  parcelId: string,
  types: readonly T[],
  on: CivilDate,
): Promise<T[]> {
  const key = await areaOfParcel(db, parcelId, on)
  if (key === null) return [...types]
  const area = areaKindOf(key)
  return types.filter((t) => areaAllows(area, t.classification))
}

export async function classificationAllowedOnParcel(
  db: DbOrTx,
  parcelId: string,
  classification: string,
  on: CivilDate,
): Promise<boolean> {
  return (await typesAllowedOnParcel(db, parcelId, [{ classification }], on)).length > 0
}

export async function typesAllowedToday<T extends { classification?: string | undefined }>(
  db: DbOrTx,
  parcelId: string,
  types: readonly T[],
  signal: AbortSignal,
): Promise<T[]> {
  if (declaredAreas().length === 0) return [...types]
  return await typesAllowedOnParcel(db, parcelId, types, await townToday(db, new Date(), signal))
}

export async function allowedOnParcelToday(
  db: DbOrTx,
  parcel: { parcelId: string; classification: string },
  now: Date,
  signal: AbortSignal,
): Promise<boolean> {
  if (declaredAreas().length === 0) return true
  const today = await townToday(db, now, signal)
  return await classificationAllowedOnParcel(db, parcel.parcelId, parcel.classification, today)
}
