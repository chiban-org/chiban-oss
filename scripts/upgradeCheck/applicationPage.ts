import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { recentApplicationActivity } from '@/features/applications/activity'
import { completenessCopy } from '@/features/applications/completenessStep'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { type Actor, loadActor } from '@/features/auth/actor'
import { loadBoardPanel } from '@/features/boards/panelData'
import { markedCompleteMessage } from '@/features/building/completeness'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { loadDeliveryGroups } from '@/features/decisions/deliveryView'
import { getPortalApplicationView } from '@/features/portal/portalView'
import {
  clockRows,
  completenessRows,
  panelRows,
  stateRows,
} from '@/test/packSuite/renderApplication'
import { deliveryRows, graphRows } from '@/test/packSuite/renderBoard'
import { type NoticeSetRow, noticeSetRows } from './noticePage'
import { loadSections, type PageContext, type PageSection, type SectionLoader } from './pageText'

export interface ApplicationRow {
  readonly id: string
  readonly number: string
  readonly projectId: string
}

export async function demoApplications(db: Db): Promise<ApplicationRow[]> {
  const result = await db.execute<{ id: string; number: string; project_id: string }>(
    sql`select id, number, project_id from applications order by number`,
  )
  return result.rows.map((row) => ({ id: row.id, number: row.number, projectId: row.project_id }))
}

async function applicantOf(db: Db, projectId: string, signal: AbortSignal): Promise<Actor | null> {
  const result = await db.execute<{ user_id: string }>(
    sql`select user_id from project_parties
        where project_id = ${projectId} and user_id is not null
        order by role, user_id limit 1`,
  )
  const userId = result.rows[0]?.user_id
  return userId === undefined ? null : await loadActor(db, userId, signal)
}

export async function applicationPage(
  context: PageContext,
  application: ApplicationRow,
  noticeSets: readonly NoticeSetRow[],
): Promise<PageSection[]> {
  const { db, staff, now, signal } = context
  const id = application.id
  const view = await getStaffApplicationView(db, staff, id, now, signal)
  if (view === null) return [{ title: 'Staff view', rows: [['none']] }]
  const loaders: SectionLoader[] = [
    [
      'State',
      async () => {
        const applicant = await applicantOf(db, application.projectId, signal)
        const portal =
          applicant === null ? null : await getPortalApplicationView(db, applicant, id, signal, now)
        return stateRows(view, portal?.ok === true ? portal.value : null)
      },
    ],
    ['Clocks', () => clockRows(view.clocks)],
    [
      'Completeness',
      async () =>
        completenessRows(completenessCopy(view), await markedCompleteMessage(db, id, signal)),
    ],
    [
      'Board panel',
      async () => {
        const panel = await loadBoardPanel(db, staff, id, signal)
        return panel === null ? [['none']] : panelRows(panel)
      },
    ],
    ...noticeSets.map(
      (set): SectionLoader => [
        `Notices ${set.subjectKind} ${set.anchorDate}`,
        async () => await noticeSetRows(db, set.id),
      ],
    ),
    [
      'Appeal graph',
      async () => graphRows(await toGraphNodes(db, await loadGraphNodeRows(db, id), signal)),
    ],
    ['Deliveries', async () => deliveryRows(await loadDeliveryGroups(db, id, signal))],
    [
      'Activity',
      async () =>
        (await recentApplicationActivity(db, staff, id, signal)).map((entry) => [entry.what]),
    ],
  ]
  return await loadSections(loaders)
}
