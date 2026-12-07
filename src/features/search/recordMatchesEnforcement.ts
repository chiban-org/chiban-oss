import { desc, eq, ilike, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { enforcementCases, parcels } from '@/db/schema'
import { caseChipStatus } from '@/features/enforcement/chipStatus'
import { CASE_STATUS_LABELS } from '@/features/enforcement/labels'
import { GROUP_LIMIT, likePattern, type SearchGroup } from './searchTypes'

export async function caseMatches(db: DbOrTx, query: string): Promise<SearchGroup> {
  const pattern = likePattern(query)
  const rows = await db
    .select({
      id: enforcementCases.id,
      number: enforcementCases.number,
      status: enforcementCases.status,
      locationText: enforcementCases.locationText,
    })
    .from(enforcementCases)
    .leftJoin(parcels, eq(parcels.id, enforcementCases.parcelId))
    .where(
      or(
        ilike(enforcementCases.number, pattern),
        ilike(enforcementCases.locationText, pattern),
        ilike(parcels.siteAddress, pattern),
        ilike(parcels.ownerName, pattern),
      ),
    )
    .orderBy(desc(enforcementCases.openedOn), desc(enforcementCases.number))
    .limit(GROUP_LIMIT)
  return {
    key: 'cases',
    label: 'Enforcement cases',
    seeAll: null,
    rows: rows.map((r) => ({
      key: r.id,
      href: `/staff/enforcement/${r.id}`,
      title: r.number,
      detail: r.locationText,
      chip: { status: caseChipStatus(r.status), label: CASE_STATUS_LABELS[r.status] },
      newTab: false,
    })),
  }
}
