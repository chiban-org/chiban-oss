import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { updateMeetingDetails } from '@/features/boards/meetingEdit'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const MORNING_OF_HEARING = new Date('2027-04-13T13:00:00Z')
const AFTER_START = new Date('2027-04-13T23:30:00Z')
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let meetingId = ''
let hearingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  const { citationId } = await requestedCitation(handle.db, store, w)
  meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
  const scheduled = await scheduleCitationHearing(
    handle.db,
    w.staff,
    { citationId, meetingId },
    signal,
    new Date('2027-04-01T16:00:00Z'),
  )
  if (!scheduled.ok) throw new Error(scheduled.error)
  hearingId = scheduled.value.hearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function notice(sentOn: string) {
  return recordCitationHearingNotice(
    handle.db,
    w.staff,
    { hearingId, sentOn: d(sentOn), method: 'certified_mail' },
    signal,
    new Date(`${sentOn}T16:00:00Z`),
  )
}

function absent(now: Date) {
  return recordCitationHearing(
    handle.db,
    store,
    w.staff,
    { hearingId, result: { appeared: false } },
    signal,
    now,
  )
}

describe('the time of a citation hearing', () => {
  it('cannot be recorded before the meeting starts in town time', async () => {
    await notice('2027-04-02')
    expect(await absent(MORNING_OF_HEARING)).toEqual(err('meeting_not_reached'))
    expect((await absent(AFTER_START)).ok).toBe(true)
  })
})

describe('a notice of a hearing whose time or place then changed', () => {
  it('no longer supports a default, and a fresh notice can be recorded', async () => {
    await notice('2027-04-02')
    const moved = await updateMeetingDetails(
      handle.db,
      w.admin,
      {
        meetingId,
        startsAtMinute: 1140,
        location: 'Room B',
        now: new Date('2027-04-03T16:00:00Z'),
      },
      signal,
    )
    expect(moved.ok).toBe(true)
    expect(await absent(AFTER_START)).toEqual(err('notice_stale'))
    expect(await notice('2027-04-05')).toEqual(ok({ timely: true }))
    expect((await absent(AFTER_START)).ok).toBe(true)
  })
})
