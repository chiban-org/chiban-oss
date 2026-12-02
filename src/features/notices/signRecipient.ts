import { inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { parcels } from '@/db/schema'
import { applicantParcelIds } from '@/features/abutters/applicantParcels'

export async function signSiteAddress(
  tx: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<string | null> {
  const ids = await applicantParcelIds(tx, applicationId, signal)
  if (ids.length === 0) return null
  const rows = await tx
    .select({ id: parcels.id, siteAddress: parcels.siteAddress })
    .from(parcels)
    .where(inArray(parcels.id, ids))
  const byId = new Map(rows.map((r) => [r.id, r.siteAddress]))
  const addresses = ids.flatMap((id) => {
    const address = byId.get(id)?.trim() ?? ''
    return address === '' ? [] : [address]
  })
  return addresses.length === 0 ? null : addresses.join('; ')
}
