import { desc, ilike, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { rtkRequests } from '@/db/schema'
import { OPEN_DUE } from '@/features/rtk/requestListSql'
import { requestStateLabel } from '@/features/rtk/requestStage'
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
      state: rtkRequests.state,
      stateCategory: rtkRequests.stateCategory,
      lifecycleKey: rtkRequests.lifecycleKey,
      lifecycleVersion: rtkRequests.lifecycleVersion,
      requesterName: rtkRequests.requesterName,
      description: rtkRequests.description,
      dueOn: OPEN_DUE,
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
        status: requestRowChipStatus(r, r.dueOn !== null && r.dueOn < today),
        label: requestStatusLabel({ ...r, stateLabel: requestStateLabel(r) }),
      },
      newTab: false,
    })),
  }
}
