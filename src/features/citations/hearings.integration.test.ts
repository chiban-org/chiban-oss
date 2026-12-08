import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citationHearings } from '@/db/schema'
import { cancelMeeting, scheduleMeeting } from '@/features/boards/meetings'
import { activeBoardRowsOfAnyKind } from '@/features/boards/townBoards'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { withdrawCitation } from '@/features/citations/responses'
import { loadMeetingView } from '@/features/hearings/meetingView'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  issuedCitation,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const NOW_0401 = new Date('2027-04-01T16:00:00Z')
const NOW_0408 = new Date('2027-04-08T16:00:00Z')
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let citationId = ''
let meetingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ citationId } = await requestedCitation(handle.db, store, w))
  meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function schedule(meeting: string, now: Date, id = citationId) {
  return scheduleCitationHearing(
    handle.db,
    w.staff,
    { citationId: id, meetingId: meeting },
    signal,
    now,
  )
}

function notice(hearingId: string, sentOn: string) {
  return recordCitationHearingNotice(
    handle.db,
    w.staff,
    { hearingId, sentOn: sentOn as CivilDate, method: 'certified_mail' },
    signal,
    NOW_0408,
  )
}

async function hearingRow(id: string) {
  const [row] = await handle.db.select().from(citationHearings).where(eq(citationHearings.id, id))
  return row
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

describe('scheduling a citation hearing', () => {
  it('measures the hearing notice back from the hearing date', async () => {
    expect(await schedule(meetingId, NOW_0401)).toEqual(
      ok({ hearingId: expect.any(String), noticeDue: '2027-04-06' }),
    )
  })

  it('refuses a hearing too soon to notice, at another board, or at a cancelled meeting', async () => {
    expect(await schedule(meetingId, NOW_0408)).toEqual(err('notice_window_passed'))
    const planning = (await activeBoardRowsOfAnyKind(handle.db)).find(
      (b) => b.boardFunction === 'planning',
    )
    if (planning === undefined) throw new Error('no planning board')
    const other = must(
      await scheduleMeeting(
        handle.db,
        w.staff,
        { boardId: planning.id, meetingDate: '2027-04-14' as CivilDate, kind: 'regular' },
        signal,
      ),
    )
    expect(await schedule(other.meetingId, NOW_0401)).toEqual(err('not_enforcement_board'))
    const cancelled = await codeBoardMeeting(handle.db, w, '2027-04-20')
    must(
      await cancelMeeting(
        handle.db,
        w.staff,
        { meetingId: cancelled, reason: 'No quorum.' },
        signal,
        NOW_0401,
      ),
    )
    expect(await schedule(cancelled, NOW_0401)).toEqual(err('meeting_cancelled'))
  })

  it('refuses a citation with no hearing request', async () => {
    const issued = await issuedCitation(handle.db, store, w)
    expect(await schedule(meetingId, NOW_0401, issued.citationId)).toEqual(
      err('no_hearing_requested'),
    )
  })

  it('asks for a new notice when the hearing moves', async () => {
    const { hearingId } = must(await schedule(meetingId, NOW_0401))
    expect(await notice(hearingId, '2027-04-02')).toEqual(ok({ timely: true }))
    const laterMeetingId = await codeBoardMeeting(handle.db, w, '2027-04-27')
    const moved = must(await schedule(laterMeetingId, NOW_0401))
    expect(await hearingRow(hearingId)).toMatchObject({ status: 'moved' })
    expect(await hearingRow(moved.hearingId)).toMatchObject({
      status: 'scheduled',
      noticeSentOn: null,
    })
    expect(await notice(hearingId, '2027-04-03')).toEqual(err('not_scheduled'))
  })

  it('marks a late notice untimely and refuses a second one', async () => {
    const { hearingId } = must(await schedule(meetingId, NOW_0401))
    expect(await notice(hearingId, '2027-04-07')).toEqual(ok({ timely: false }))
    expect(await notice(hearingId, '2027-04-07')).toEqual(err('already_recorded'))
  })

  it('lists the citation hearing on the meeting', async () => {
    must(await schedule(meetingId, NOW_0401))
    const view = await loadMeetingView(handle.db, w.staff, meetingId, signal)
    expect(view?.citationHearings).toEqual([
      {
        citationNumber: 'CT-2027-0001',
        caseId: expect.any(String),
        caseNumber: expect.stringMatching(/^EC-/),
        status: 'scheduled',
      },
    ])
  })

  it('cancels the hearing when the citation is withdrawn and refuses its notice', async () => {
    const { hearingId } = must(await schedule(meetingId, NOW_0401))
    must(
      await withdrawCitation(
        handle.db,
        w.staff,
        { citationId, reason: 'Issued in error.' },
        signal,
        new Date('2027-04-05T16:00:00Z'),
      ),
    )
    expect(await hearingRow(hearingId)).toMatchObject({ status: 'cancelled' })
    expect(
      (await loadMeetingView(handle.db, w.staff, meetingId, signal))?.citationHearings,
    ).toEqual([])
    expect(await notice(hearingId, '2027-04-02')).toEqual(err('not_awaiting_hearing'))
  })
})
