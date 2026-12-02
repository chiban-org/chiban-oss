import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { uuidArray } from '@/db/uuidList'
import { applicantParcelIds } from '@/features/abutters/applicantParcels'
import { projectedSridParam } from '@/features/abutters/projection/srid'
import { proximityVerdict } from '@/features/abutters/proximityRule'
import { proximityDetermination } from '@/features/determinations/declared'
import { getLayerStatus } from '@/features/gis/layerStatus'
import { type HonestValue, honestFromLayer } from '@/features/honest/honest'
import type { ProximityRule } from '@/features/packs/schema'

export type ProximitySuggestion = HonestValue<{ within: boolean; withinFt: number | null }>

function requireProximity(): NonNullable<ReturnType<typeof proximityDetermination>> {
  const proximity = proximityDetermination()
  if (proximity === null) {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'The jurisdiction pack has no rule for this', {
      role: 'proximityNotice',
    })
  }
  return proximity
}

export function proximityRule(): ProximityRule {
  return requireProximity().rule
}

async function anyUnmapped(db: DbOrTx, parcelIds: string[]): Promise<boolean> {
  const result = await db.execute<{ unmapped: number }>(sql`
    select count(*)::int as unmapped from parcels
    where id = any(${uuidArray(parcelIds)}) and geom is null
  `)
  return (result.rows[0]?.unmapped ?? 0) > 0
}

export async function suggestProximity(
  db: DbOrTx,
  applicationId: string,
  now: Date,
  signal: AbortSignal,
): Promise<ProximitySuggestion> {
  signal.throwIfAborted()
  const rule = proximityRule()
  const status = await getLayerStatus(db, rule.layer, now, signal)
  if (status.state === 'not_configured') return { state: 'unknown' }
  const parcelIds = await applicantParcelIds(db, applicationId, signal)
  if (parcelIds.length === 0) return { state: 'unknown' }
  const srid = projectedSridParam()
  const result = await db.execute<{ feet: number | null }>(sql`
    select min(ST_Distance(ST_Transform(p.geom, ${srid}), ST_Transform(w.geom, ${srid})))::float8 as feet
    from parcels p
    cross join gis_features w
    where p.id = any(${uuidArray(parcelIds)})
      and p.geom is not null
      and w.layer_key = ${rule.layer}
  `)
  const feet = result.rows[0]?.feet ?? null
  const verdict = proximityVerdict(rule, feet)
  if (!verdict.within && (await anyUnmapped(db, parcelIds))) return { state: 'unknown' }
  return honestFromLayer(status, { within: verdict.within, withinFt: feet })
}
