import { NH_PACK } from '@packs/nh'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { scheduleHearing } from '@/features/hearings/hearings'
import { loadHearingView } from '@/features/hearings/views'
import { setActivePackForTest } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'
import {
  type BoardWorld,
  boardIdSql,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_RECOMMEND_EARLIER } from '@/test/packs/xx/recommendEarlier'

const signal = new AbortController().signal
const HEARING_DATE = '2027-04-15'
const recommending = {
  ...NH_PACK,
  counting: {
    ...NH_PACK.counting,
    beforeDirection: XX_RECOMMEND_EARLIER.counting.beforeDirection,
  },
}
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(recommending)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: [HEARING_DATE] })
})
afterEach(async () => {
  await handle.drop()
})

async function scheduledHearing() {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await recordNoRegionalImpact(handle.db, world, id, 'no')
  await issueListWithRecipients(handle.db, world, id, [recipient(1)])
  const [meeting] = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) =>
      and(eq(m.meetingDate, HEARING_DATE), eq(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId: id, meetingId: meeting?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
  return scheduled.value.hearingId
}

describe('the hearing notice checklist', () => {
  it('shows the recommended day stored on each notice item', async () => {
    const view = await loadHearingView(handle.db, world.staff, await scheduledHearing(), signal)
    const mail = view?.checklist.find((i) => i.channel === 'Verified mail')
    expect(mail?.dueOn).toBe(formatCivilDate('2027-04-12'))
    expect(mail?.recommendedOn).toBe(formatCivilDate('2027-04-09'))
    expect(view?.proofMethods).toEqual([
      'certified_mail',
      'certificate_of_mailing',
      'other_carrier_with_evidence',
      'first_class_mail',
      'newspaper_publication',
      'posting',
      'website_posting',
    ])
  })
})
