import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardMeetings, hearings, noticeSets } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, openSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'
import { checkVenue } from './bodyVoteVenue'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

let handle: TestDb
let world: LifecycleWorld
let applicationId: string
let hearingId: string
let scheduledOnly: string
let meeting0310: string
let meeting0324: string

async function meetingOn(date: string): Promise<string> {
  const [row] = await handle.db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(and(eq(boardMeetings.boardId, world.landBoardId), eq(boardMeetings.meetingDate, date)))
  return row?.id ?? ''
}

async function hearingOn(meetingId: string, status: 'held' | 'scheduled', heldOn: string | null) {
  const [notice] = await handle.db
    .insert(noticeSets)
    .values({ subjectKind: 'hearing', subjectId: crypto.randomUUID(), anchorDate: '2027-03-01' })
    .returning({ id: noticeSets.id })
  const [row] = await handle.db
    .insert(hearings)
    .values({
      caseKind: 'application',
      caseId: applicationId,
      applicationId,
      meetingId,
      kind: 'public_hearing',
      status,
      heldOn,
      noticeSetId: notice?.id ?? '',
      createdBy: world.staff.userId,
    })
    .returning({ id: hearings.id })
  return row?.id ?? ''
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  applicationId = (await openSiteReview(handle.db, world, '2027-03-01')).id
  meeting0310 = await meetingOn('2027-03-10')
  meeting0324 = await meetingOn('2027-03-24')
  hearingId = await hearingOn(meeting0310, 'held', '2027-03-10')
  scheduledOnly = await hearingOn(meeting0324, 'scheduled', null)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function check(payload: { hearing_id: string; meeting_id?: string }, votedOn: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  if (app === null) throw new Error('missing application')
  return await handle.db.transaction((tx) => checkVenue(tx, app, payload, d(votedOn), signal))
}

describe('the body vote venue', () => {
  it('refuses a vote date that is not the date of the hearing meeting', async () => {
    const result = await check({ hearing_id: hearingId }, '2027-03-11')
    expect(result.ok ? null : result.error).toBe('vote_not_at_meeting')
  })

  it('refuses a vote date that is not the date of the chosen later meeting', async () => {
    const result = await check({ hearing_id: hearingId, meeting_id: meeting0324 }, '2027-03-25')
    expect(result.ok ? null : result.error).toBe('vote_not_at_meeting')
  })

  it('refuses a hearing that is only scheduled', async () => {
    const result = await check({ hearing_id: scheduledOnly }, '2027-03-10')
    expect(result.ok ? null : result.error).toBe('hearing_not_held')
  })

  it('refuses a vote dated before the hearing', async () => {
    const result = await check({ hearing_id: hearingId }, '2027-03-09')
    expect(result.ok ? null : result.error).toBe('before_meeting')
  })

  it('accepts the hearing meeting and the later meeting of the deciding board', async () => {
    expect(await check({ hearing_id: hearingId }, '2027-03-10')).toEqual(
      ok({ hearingId, meetingId: meeting0310 }),
    )
    expect(await check({ hearing_id: hearingId, meeting_id: meeting0324 }, '2027-03-24')).toEqual(
      ok({ hearingId, meetingId: meeting0324 }),
    )
  })
})
