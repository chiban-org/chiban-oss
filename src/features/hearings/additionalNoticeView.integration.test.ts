import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { scheduleHearing } from '@/features/hearings/hearings'
import { loadHearingView } from '@/features/hearings/views'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  boardIdSql,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { xxNoticeWindowPack } from '@/test/packs/xx/noticeWindow'

const signal = new AbortController().signal
const HEARING_DATE = '2027-04-15'
let handle: TestDb

afterEach(async () => {
  await handle.drop()
})

async function viewUnder(pack: typeof XX_PACK) {
  setActivePackForTest(pack)
  handle = await makeTestDb()
  const world: BoardWorld = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack,
    classificationKey: 'xx.board_variance',
  })
  const applicationId = await submitBoardApplication(
    handle.db,
    world,
    world.zbaTypeKey,
    '2027-03-02',
  )
  await issueListWithRecipients(handle.db, world, applicationId, [recipient(1)])
  const [meeting] = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) =>
      and(eq(m.meetingDate, HEARING_DATE), eq(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId: meeting?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
  return await loadHearingView(handle.db, world.staff, scheduled.value.hearingId, signal)
}

beforeAll(() => {
  setActivePackForTest(XX_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(() => {
  setActivePackForTest(XX_PACK)
})

describe('the additional notice choice on a hearing', () => {
  it('is offered when a notice item has an earliest day', async () => {
    expect((await viewUnder(xxNoticeWindowPack()))?.offersAdditionalNotice).toBe(true)
  })

  it('is not offered when no notice item has an earliest day', async () => {
    expect((await viewUnder(XX_PACK))?.offersAdditionalNotice).toBe(false)
  })
})
