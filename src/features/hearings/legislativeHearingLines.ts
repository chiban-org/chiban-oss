import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { legislativeHearings } from '@/db/schema'
import { minuteToTimeInput } from '@/features/boards/meetingTime'
import { formatCivilDate } from '@/lib/formatDate'

export interface LegislativeHearingLine {
  id: string
  hearingOn: string
  startsAt: string | null
  location: string | null
  text: string
  scheduled: boolean
}

const STATUS_WORDS = { scheduled: 'scheduled', moved: 'moved', held: 'held' } as const

export async function loadLegislativeHearingLines(
  db: DbOrTx,
  applicationId: string,
): Promise<LegislativeHearingLine[]> {
  const rows = await db
    .select()
    .from(legislativeHearings)
    .where(eq(legislativeHearings.applicationId, applicationId))
    .orderBy(asc(legislativeHearings.recordedAt))
  return rows.map((h) => ({
    id: h.id,
    hearingOn: h.hearingOn,
    startsAt: h.startsAtMinute === null ? null : minuteToTimeInput(h.startsAtMinute),
    location: h.location,
    text: `Council hearing ${formatCivilDate(h.hearingOn)}, ${STATUS_WORDS[h.status]}`,
    scheduled: h.status === 'scheduled',
  }))
}
