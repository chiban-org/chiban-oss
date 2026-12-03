import { and, asc, eq, ne } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { legislativeHearings } from '@/db/schema'
import { loadNoticeWork, type NoticeWork } from '@/features/notices/noticeWork'
import { legislativeBoardShort } from '@/features/packs/vocabulary'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface CouncilHearingNotices {
  legislativeHearingId: string
  title: string
  scheduled: boolean
  work: NoticeWork
}

export async function loadCouncilHearingNotices(
  db: Db,
  applicationId: string,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CouncilHearingNotices[]> {
  const rows = await db
    .select()
    .from(legislativeHearings)
    .where(
      and(
        eq(legislativeHearings.applicationId, applicationId),
        ne(legislativeHearings.status, 'moved'),
      ),
    )
    .orderBy(asc(legislativeHearings.recordedAt))
  const out: CouncilHearingNotices[] = []
  for (const row of rows) {
    out.push({
      legislativeHearingId: row.id,
      title: `Notices for the ${legislativeBoardShort().toLowerCase()} hearing on ${formatCivilDate(row.hearingOn)}`,
      scheduled: row.status === 'scheduled',
      work: await loadNoticeWork(
        db,
        {
          applicationId,
          setId: row.noticeSetId,
          hearingOn: (row.heldOn ?? row.hearingOn) as CivilDate,
          held: row.status === 'held',
          today,
        },
        signal,
      ),
    })
  }
  return out
}
