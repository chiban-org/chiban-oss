import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { parcelAreas, parcels } from '@/db/schema'
import { loadPack } from '@/features/packs/loadPack'
import { displayIdsFor } from '@/features/parcels/displayId'
import { searchParcels } from '@/features/parcels/searchParcels'
import type { CivilDate } from '@/types/civilDate'
import { declaredAreas, parcelAreaOn } from './parcelAreas'

export interface AreaParcel {
  parcelId: string
  address: string
  displayId: string
  areaKind: string
  validFrom: CivilDate | null
}

export interface AreaGroup {
  key: string
  label: string
  isDefault: boolean
  parcels: AreaParcel[]
}

const NO_ADDRESS = 'Address not on file'

export async function areaGroups(db: DbOrTx): Promise<AreaGroup[]> {
  const keys = declaredAreas().map((a) => a.key)
  const rows =
    keys.length === 0
      ? []
      : await db
          .select({
            parcelId: parcelAreas.parcelId,
            areaKind: parcelAreas.areaKind,
            validFrom: parcelAreas.validFrom,
            address: parcels.siteAddress,
          })
          .from(parcelAreas)
          .innerJoin(parcels, eq(parcels.id, parcelAreas.parcelId))
          .where(and(isNull(parcelAreas.validTo), inArray(parcelAreas.areaKind, keys)))
          .orderBy(asc(parcels.siteAddress))
  const display = await displayIdsFor(
    db,
    rows.map((r) => r.parcelId),
  )
  const fallback = loadPack().defaultArea
  return declaredAreas().map((area) => ({
    key: area.key,
    label: area.label,
    isDefault: area.key === fallback,
    parcels: rows
      .filter((r) => r.areaKind === area.key)
      .map((r) => ({
        parcelId: r.parcelId,
        address: r.address ?? NO_ADDRESS,
        displayId: display.get(r.parcelId) ?? '',
        areaKind: r.areaKind,
        validFrom: r.validFrom as CivilDate,
      })),
  }))
}

export async function parcelsMatching(
  db: DbOrTx,
  q: string,
  on: CivilDate,
  signal: AbortSignal,
): Promise<AreaParcel[]> {
  const hits = (await searchParcels(db, { q }, signal)).filter((h) => h.status !== 'retired')
  const display = await displayIdsFor(
    db,
    hits.map((h) => h.parcelId),
  )
  const found: AreaParcel[] = []
  for (const hit of hits) {
    found.push({
      parcelId: hit.parcelId,
      address: hit.siteAddress ?? NO_ADDRESS,
      displayId: display.get(hit.parcelId) ?? '',
      areaKind: await parcelAreaOn(db, hit.parcelId, on),
      validFrom: null,
    })
  }
  return found
}
