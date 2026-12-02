import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { legislativeHearings } from '@/db/schema'
import { formatCivilDate } from '@/lib/formatDate'
import { transmittalOf } from './transmittal'

export interface CouncilHearingLine {
  id: string
  hearingOn: string
  text: string
  scheduled: boolean
}

export interface CouncilPanel {
  transmittalText: string | null
  offersTransmittal: boolean
  offersHearing: boolean
  hearings: CouncilHearingLine[]
}

const STATUS_WORDS = { scheduled: 'scheduled', moved: 'moved', held: 'held' } as const

export async function loadCouncilPanel(
  db: DbOrTx,
  applicationId: string,
  forwarded: boolean,
): Promise<CouncilPanel> {
  const transmittal = await transmittalOf(db, applicationId)
  const rows = await db
    .select()
    .from(legislativeHearings)
    .where(eq(legislativeHearings.applicationId, applicationId))
    .orderBy(asc(legislativeHearings.recordedAt))
  const hearings = rows.map((h) => ({
    id: h.id,
    hearingOn: h.hearingOn,
    text: `Council hearing ${formatCivilDate(h.hearingOn)}, ${STATUS_WORDS[h.status]}`,
    scheduled: h.status === 'scheduled',
  }))
  return {
    transmittalText:
      transmittal === null
        ? null
        : `Sent to the legislative body on ${formatCivilDate(transmittal.transmittedOn)}.`,
    offersTransmittal: forwarded && transmittal === null,
    offersHearing: transmittal !== null && !hearings.some((h) => h.scheduled),
    hearings,
  }
}
