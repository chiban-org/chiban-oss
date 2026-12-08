import { and, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { inspections } from '@/db/schema'
import { hasFullRecordAccess } from '@/features/access/roles'
import { inspectionName } from '@/features/inspections/inspectorFocus'
import { loadSiteInfo } from '@/features/inspections/siteInfo'
import {
  inspectionStateLabel,
  standingChip,
  standingIn,
  standingOf,
} from '@/features/inspections/standing'
import { utcToLocal } from '@/features/inspections/zonedTime'
import { inspectionOpenGroup } from '@/features/parcels/openGroups'
import {
  type ParcelRecordSummary,
  registerParcelRecordSource,
  type Viewer,
} from '@/features/parcels/recordSources'
import { getTownSettings } from '@/features/town/settings'
import type { CivilDate } from '@/types/civilDate'

const FALLBACK_ZONE = 'America/New_York'

export async function summarizeInspections(
  db: DbOrTx,
  ids: string[],
  viewer: Viewer,
  signal: AbortSignal,
): Promise<ParcelRecordSummary[]> {
  const full = viewer.kind === 'actor' && hasFullRecordAccess(viewer.actor)
  const rows = await db
    .select()
    .from(inspections)
    .where(
      and(
        inArray(inspections.id, ids),
        full ? undefined : standingIn('booked', 'passed', 'failed'),
      ),
    )
  const town = await getTownSettings(db, signal)
  const zone = town.ok ? town.value.timeZone : FALLBACK_ZONE
  const out: ParcelRecordSummary[] = []
  for (const row of rows) {
    const standing = standingOf(row)
    const site = await loadSiteInfo(db, row.applicationId, new Date(), signal)
    const decidedOn =
      row.resultRecordedAt === null ? null : utcToLocal(row.resultRecordedAt, zone).date
    const requestedOn = utcToLocal(row.requestedAt, zone).date
    out.push({
      kind: 'inspection',
      recordId: row.id,
      title: inspectionName(row),
      number: site?.applicationNumber ?? null,
      status: { label: inspectionStateLabel(row), chip: standingChip(standing) },
      date: (decidedOn ?? row.scheduledDate ?? requestedOn) as CivilDate,
      type: { key: 'inspection', label: 'Inspection' },
      closed: inspectionOpenGroup(standing) === null,
      openAs: inspectionOpenGroup(standing),
      scheduled: row.scheduledDate as CivilDate | null,
      dates: {
        filed: requestedOn,
        issued: null,
        expires: null,
        closed: decidedOn,
      },
      href: full ? `/staff/inspections/${row.id}` : null,
      note: full ? row.resultNotes : null,
    })
  }
  return out
}

export function registerInspectionRecordSource(): void {
  registerParcelRecordSource({ kind: 'inspection', summarize: summarizeInspections })
}

registerInspectionRecordSource()
