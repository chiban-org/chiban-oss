import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { legislativeActions, legislativeHearings } from '@/db/schema'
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
  actionText: string | null
  offersAction: boolean
}

const STATUS_WORDS = { scheduled: 'scheduled', moved: 'moved', held: 'held' } as const

const ACTION_WORDS = {
  adopted: 'adopted the map amendment',
  adopted_with_conditions: 'adopted the map amendment with conditions',
  denied: 'denied the map amendment',
} as const

async function actionTextOf(db: DbOrTx, applicationId: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(legislativeActions)
    .where(eq(legislativeActions.applicationId, applicationId))
  if (row === undefined) return null
  const late = row.late ? ' The vote came after the 90th day.' : ''
  return `The legislative body ${ACTION_WORDS[row.result]} on ${formatCivilDate(row.votedOn)}.${late}`
}

export async function loadCouncilPanel(
  db: DbOrTx,
  applicationId: string,
  status: { forwarded: boolean; state: string; awaitingRequest: boolean },
): Promise<CouncilPanel> {
  const { forwarded, state } = status
  const transmittal = await transmittalOf(db, applicationId)
  const rows = await db
    .select()
    .from(legislativeHearings)
    .where(eq(legislativeHearings.applicationId, applicationId))
    .orderBy(asc(legislativeHearings.recordedAt))
  const actionText = await actionTextOf(db, applicationId)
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
    actionText,
    offersAction:
      transmittal !== null &&
      actionText === null &&
      state === 'under_review' &&
      !status.awaitingRequest,
  }
}
