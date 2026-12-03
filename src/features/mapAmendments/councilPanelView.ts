import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { legislativeActions, legislativeHearings } from '@/db/schema'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { minuteToTimeInput } from '@/features/boards/meetingTime'
import { formatCivilDate } from '@/lib/formatDate'
import { byLawClockOf } from './legislativeActionChecks'
import { STATES_A_FIRED_OUTCOME_LEAVES } from './supersede'
import { transmittalOf } from './transmittal'

export interface CouncilHearingLine {
  id: string
  hearingOn: string
  startsAt: string | null
  location: string | null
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
  lateVoteBy: string | null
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

async function lateVoteBy(db: DbOrTx, applicationId: string, state: string) {
  if (!STATES_A_FIRED_OUTCOME_LEAVES.includes(state)) return null
  const fired = await liveFiredOutcome(db, applicationId)
  if (fired?.result !== 'recommendation_final') return null
  return (await byLawClockOf(db, applicationId, 'legislative'))?.currentDue ?? null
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
    startsAt: h.startsAtMinute === null ? null : minuteToTimeInput(h.startsAtMinute),
    location: h.location,
    text: `Council hearing ${formatCivilDate(h.hearingOn)}, ${STATUS_WORDS[h.status]}`,
    scheduled: h.status === 'scheduled',
  }))
  return {
    transmittalText:
      transmittal === null
        ? null
        : `Sent to the legislative body on ${formatCivilDate(transmittal.transmittedOn)}.`,
    offersTransmittal: forwarded && transmittal === null,
    offersHearing:
      transmittal !== null &&
      actionText === null &&
      !status.awaitingRequest &&
      !hearings.some((h) => h.scheduled),
    hearings,
    actionText,
    offersAction:
      transmittal !== null &&
      actionText === null &&
      state === 'under_review' &&
      !status.awaitingRequest,
    lateVoteBy:
      transmittal !== null && actionText === null
        ? await lateVoteBy(db, applicationId, state)
        : null,
  }
}
