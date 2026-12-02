import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applications, noticeSets } from '@/db/schema'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { loadHearingView } from '@/features/hearings/views'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import {
  type BoardWorld,
  boardIdSql,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_OPTION_NOTICE, XX_OPTION_NOTICE_KEY } from '@/test/packs/xx/optionNotice'
import { xxPackWith } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const HEARING_DATE = '2027-04-15'
const NOW = new Date(`${HEARING_DATE}T16:00:00Z`)
const pack: StatePack = xxPackWith({
  manifest: {
    rules: XX_OPTION_NOTICE.manifest.rules,
    classifications: XX_OPTION_NOTICE.manifest.classifications.map((c) =>
      c.key === 'xx.board_variance' ? { ...c, noticeRequirementKeys: [XX_OPTION_NOTICE_KEY] } : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: XX_OPTION_NOTICE.manifest.rules }] },
})
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

async function scheduledWithOptionOff() {
  const applicationId = await submitBoardApplication(
    handle.db,
    world,
    world.zbaTypeKey,
    '2027-03-02',
  )
  await handle.db
    .update(applications)
    .set({ applicability: { 'xx.permits_issued': false } })
    .where(eq(applications.id, applicationId))
  await issueListWithRecipients(handle.db, world, applicationId, [recipient(1)])
  const [meeting] = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: same }) =>
      and(same(m.meetingDate, HEARING_DATE), same(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId: meeting?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
  return scheduled.value.hearingId
}

describe('a hearing whose only notice requirement the town switched off', () => {
  it('can be marked properly noticed and held with no notice items', async () => {
    const hearingId = await scheduledWithOptionOff()
    expect(
      (await loadHearingView(handle.db, world.staff, hearingId, signal))?.noticesNotRequired,
    ).toBe(true)
    expect(await markProperlyNoticed(handle.db, world.staff, hearingId, signal, NOW)).toEqual({
      ok: true,
      value: undefined,
    })
    const held = await markHearingHeld(
      handle.db,
      world.staff,
      { hearingId, heldOn: HEARING_DATE as CivilDate },
      signal,
      NOW,
    )
    expect(held.ok).toBe(true)
  })

  it('still treats an empty set that was not emptied by an option as not properly noticed', async () => {
    const [set] = await handle.db
      .insert(noticeSets)
      .values({ subjectKind: 'hearing', subjectId: randomUUID(), anchorDate: HEARING_DATE })
      .returning({ id: noticeSets.id })
    expect((await noticeStatus(handle.db, set?.id ?? '', signal)).properlyNoticed).toBe(false)
  })
})
