import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueFixtureList } from '@/test/listFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES, XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const TYPE = 'SP'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, TYPE, TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, date), eq(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

describe('a combined submission and hearing at board intake', () => {
  it('is scheduled on a lifecycle whose intake exit is the acceptance vote', async () => {
    const { applicationId } = await makeApplication(
      handle.db,
      world,
      { state: 'submitted', receivedDate: '2027-03-02' },
      at('2027-03-02'),
      TYPE,
    )
    await issueFixtureList(handle.db, world, applicationId, '2027-03-02')
    const { scheduleHearingAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
    const sent = await postAction(
      handle.db,
      world.admin,
      scheduleHearingAction,
      {
        applicationId,
        meetingId: await landBoardMeeting('2027-03-24'),
        kind: 'submission_and_hearing',
      },
      at('2027-03-03'),
    )
    expect(sent).toMatchObject({ ok: true })
  })
})
