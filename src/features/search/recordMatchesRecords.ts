import { desc, ilike, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { rtkRequests } from '@/db/schema'
import { requestRowChipStatus, requestStatusLabel } from '@/features/rtk/requestStatus'
import type { CivilDate } from '@/types/civilDate'
import { GROUP_LIMIT, joinDetail, likePattern, type SearchGroup } from './searchTypes'

export async function requestMatches(
  db: DbOrTx,
  query: string,
  today: CivilDate,
): Promise<SearchGroup> {
  const pattern = likePattern(query)
  const rows = await db
    .select({
      id: rtkRequests.id,
      number: rtkRequests.number,
      status: rtkRequests.status,
      requesterName: rtkRequests.requesterName,
      description: rtkRequests.description,
      dueOn: rtkRequests.openDueOn,
      firstResponseKind: rtkRequests.firstResponseKind,
    })
    .from(rtkRequests)
    .where(
      or(
        ilike(rtkRequests.number, pattern),
        ilike(rtkRequests.requesterName, pattern),
        ilike(rtkRequests.description, pattern),
      ),
    )
    .orderBy(desc(rtkRequests.receivedOn), desc(rtkRequests.number))
    .limit(GROUP_LIMIT)
  return {
    key: 'requests',
    label: 'Requests',
    seeAll: null,
    rows: rows.map((r) => ({
      key: r.id,
      href: `/staff/records/requests/${r.id}`,
      title: r.number,
      detail: joinDetail([r.requesterName, r.description]),
      chip: {
        status: requestRowChipStatus(
          r.status,
          r.dueOn !== null && r.dueOn < today,
          r.firstResponseKind,
        ),
        label: requestStatusLabel(r),
      },
      newTab: false,
    })),
  }
}
