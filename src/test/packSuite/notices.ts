import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { noticeItems } from '@/db/schema'
import { recentApplicationActivity } from '@/features/applications/activity'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadBoardPanel } from '@/features/boards/panelData'
import { loadPack } from '@/features/packs/loadPack'
import type { ScenarioBoardCase } from '@/features/packs/schema'
import { scheduledBoardCase } from '@/test/packSuite/boardFlow'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, panelRows } from '@/test/packSuite/renderApplication'
import { noticeRows } from '@/test/packSuite/renderBoard'
import type { ResolvedSource } from '@/test/packSuite/resolvedRecipients'
import type { SuiteWorld } from '@/test/packSuite/world'

const signal = new AbortController().signal

async function itemsOf(db: Db, setId: string) {
  return await db.select().from(noticeItems).where(eq(noticeItems.setId, setId))
}

export async function noticePin(
  db: Db,
  world: SuiteWorld,
  c: ScenarioBoardCase,
  resolved: ResolvedSource | null = null,
): Promise<string> {
  const scheduled = await scheduledBoardCase(db, world, c, resolved)
  const now = atSuiteTime(c.hearing.meetingOn)
  const view = await getStaffApplicationView(db, world.staff, scheduled.applicationId, now, signal)
  const panel = await loadBoardPanel(db, world.staff, scheduled.applicationId, signal)
  if (view === null || panel === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'no board application view')
  }
  const pack = loadPack()
  const sections: PinSection[] = [
    {
      title: 'Receipt notices',
      rows:
        scheduled.receiptSetId === null
          ? []
          : noticeRows(await itemsOf(db, scheduled.receiptSetId), pack),
    },
    { title: 'Hearing notices', rows: noticeRows(await itemsOf(db, scheduled.noticeSetId), pack) },
    { title: 'Clocks', rows: clockRows(view.clocks) },
    { title: 'Board panel', rows: panelRows(panel) },
  ]
  return renderPin(sections)
}

export async function noticeActivityPin(
  db: Db,
  world: SuiteWorld,
  c: ScenarioBoardCase,
): Promise<string> {
  const scheduled = await scheduledBoardCase(db, world, c, null)
  const activity = await recentApplicationActivity(db, world.staff, scheduled.applicationId, signal)
  return renderPin([
    {
      title: 'Activity',
      rows: activity
        .filter((entry) => entry.what.includes('determination'))
        .map((entry) => [entry.what]),
    },
  ])
}
