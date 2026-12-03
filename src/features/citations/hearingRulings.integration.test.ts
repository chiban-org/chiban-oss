import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type HearingResult, recordCitationHearing } from '@/features/citations/hearingOutcome'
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
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const AFTER_START = new Date('2027-04-13T23:30:00Z')
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let hearingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  const { citationId } = await requestedCitation(handle.db, store, w)
  const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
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

function hold(result: HearingResult) {
  return recordCitationHearing(
    handle.db,
    store,
    w.staff,
    { hearingId, result },
    signal,
    AFTER_START,
  )
}

const UPHELD = {
  appeared: true as const,
  outcome: 'upheld' as const,
  findings: 'Cars were parked in the front yard.',
  orderIssuedOn: d('2027-04-13'),
  fineCents: 20000,
  remedy: null,
}

describe('the fines a hearing order may impose', () => {
  it('refuses a fine and a conditional fine that together exceed the maximum', async () => {
    await notice('2027-04-02')
    const remedy = { text: 'Move the cars.', dueOn: d('2027-05-01'), fineIfNotRemediedCents: 10000 }
    expect(await hold({ ...UPHELD, remedy })).toEqual(err('fine_over_maximum'))
    expect((await hold({ ...UPHELD, fineCents: 15000, remedy })).ok).toBe(true)
  })
})

describe('a heard outcome after a defective hearing notice', () => {
  it('is refused unless staff confirm the person appeared and did not ask for a continuance', async () => {
    expect(await hold(UPHELD)).toEqual(err('notice_missing'))
    await notice('2027-04-08')
    expect(await hold(UPHELD)).toEqual(err('notice_late'))
    expect((await hold({ ...UPHELD, continuanceDeclined: true })).ok).toBe(true)
  })
})
