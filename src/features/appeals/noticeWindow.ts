import type { DbOrTx } from '@/db/client'
import type { appealNodes } from '@/db/schema'
import type { ProjectFinality } from '@/features/appeals/projectFinality'
import { ruleWindowDue, windowDue } from '@/features/appeals/routeWindow'
import { loadAppealedDecisionDate } from '@/features/applications/appealTimeliness'
import { loadApplicationContext } from '@/features/applications/context'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { packRoles } from '@/features/packs/roles'
import type { CivilDate } from '@/types/civilDate'

type NodeRow = typeof appealNodes.$inferSelect

async function dateAppealedDecisionWasReceived(
  db: DbOrTx,
  parent: NodeRow,
  window: { appealApplicationId: string | null; ruleKey: string },
  signal: AbortSignal,
): Promise<CivilDate | null> {
  if (parent.kind !== 'administrative_decision') return null
  if (window.ruleKey !== packRoles().rules.adminAppealToBoard) return null
  if (window.appealApplicationId === null) return null
  const app = await loadApplicationContext(db, window.appealApplicationId, signal)
  const received = await loadAppealedDecisionDate(db, app, signal)
  return received === parent.occurredOn ? null : received
}

export async function filingWindowDue(
  db: DbOrTx,
  parent: NodeRow,
  window: {
    appealApplicationId: string | null
    clockApplicationId: string | null
    ruleKey: string
    finality: ProjectFinality | null
  },
  signal: AbortSignal,
): Promise<CivilDate> {
  const { ruleKey, finality } = window
  const receivedOn = await dateAppealedDecisionWasReceived(db, parent, window, signal)
  if (receivedOn === null) {
    return await windowDue(
      db,
      parent,
      { applicationId: window.clockApplicationId, ruleKey, finality },
      signal,
    )
  }
  return await ruleWindowDue(
    db,
    { ...parent, occurredOn: receivedOn },
    { ruleKey, finality: null, calendar: await loadTownCalendar(db, signal) },
    signal,
  )
}
