import type { DbOrTx } from '@/db/client'
import { type ParcelSearchHit, searchParcels } from '@/features/parcels/searchParcels'
import { sameAddress } from './addressMatch'
import { type ExactRecord, GROUP_LIMIT, joinDetail, type SearchGroup } from './searchTypes'

export { caseMatches } from './recordMatchesEnforcement'
export { requestMatches } from './recordMatchesRecords'

export interface ParcelMatches {
  group: SearchGroup
  atAddress: boolean
  exact: ExactRecord | null
}

export async function parcelMatches(
  db: DbOrTx,
  query: string,
  signal: AbortSignal,
): Promise<ParcelMatches> {
  const found = await searchParcels(db, { q: query, limit: GROUP_LIMIT }, signal)
  const atAddress = found.filter((hit) => sameAddress(hit.siteAddress, query))
  const hits = [...atAddress, ...found.filter((hit) => !atAddress.includes(hit))]
  const active = atAddress.filter((hit) => hit.status === 'active')
  const only = active.length === 1 ? active[0] : undefined
  return {
    atAddress: atAddress.length > 0,
    exact:
      only === undefined
        ? null
        : {
            kind: 'parcel',
            number: only.displayId ?? only.siteAddress ?? query,
            href: `/staff/parcels/${only.parcelId}`,
            newTab: false,
          },
    group: parcelGroup(hits),
  }
}

function parcelGroup(hits: readonly ParcelSearchHit[]): SearchGroup {
  return {
    key: 'parcels',
    label: 'Parcels',
    seeAll: null,
    rows: hits.map((hit) => ({
      key: hit.parcelId,
      href: `/staff/parcels/${hit.parcelId}`,
      title: hit.displayId ?? 'No map-lot ID',
      detail: joinDetail([hit.siteAddress, hit.ownerName]),
      chip: hit.status === 'retired' ? { status: 'neutral', label: 'Retired' } : null,
      newTab: false,
    })),
  }
}
