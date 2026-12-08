import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations } from '@/db/schema'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW_0401 = new Date('2027-04-01T16:00:00Z')
const NOW_0414 = new Date('2027-04-14T16:00:00Z')
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let citationId = ''
let hearingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ citationId } = await requestedCitation(handle.db, store, w))
  const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
  const scheduled = await scheduleCitationHearing(
    handle.db,
    w.staff,
    { citationId, meetingId },
    signal,
    NOW_0401,
  )
  if (!scheduled.ok) throw new Error(scheduled.error)
  hearingId = scheduled.value.hearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function hearingLockFree(): Promise<boolean> {
  try {
    await handle.db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from citation_hearings where id = ${hearingId} for update nowait`,
      )
    })
    return true
  } catch {
    return false
  }
}

async function whileCitationHeld(work: () => Promise<unknown>): Promise<boolean> {
  const holder = await holdOpen(handle.db, async (tx) => {
    await tx.select().from(citations).where(eq(citations.id, citationId)).for('update')
  })
  const running = work()
  expect(await blockedOrSettled(handle.db, running)).toBe('blocked')
  const free = await hearingLockFree()
  await holder.commit()
  await running
  return free
}

describe('citation hearing lock order', () => {
  it('locks the citation before the hearing when recording the notice', async () => {
    const free = await whileCitationHeld(() =>
      recordCitationHearingNotice(
        handle.db,
        w.staff,
        { hearingId, sentOn: '2027-04-02' as CivilDate, method: 'certified_mail' },
        signal,
        NOW_0401,
      ),
    )
    expect(free).toBe(true)
  })

  it('locks the citation before the hearing when recording the hearing', async () => {
    const free = await whileCitationHeld(() =>
      recordCitationHearing(
        handle.db,
        store,
        w.staff,
        { hearingId, result: { appeared: false } },
        signal,
        NOW_0414,
      ),
    )
    expect(free).toBe(true)
  })

  it('waits for an office closure edit before the hearing notice locks the citation', async () => {
    const { waited, free, result } = await closureLockFirst(
      handle.db,
      { kind: 'citation', id: citationId },
      () =>
        recordCitationHearingNotice(
          handle.db,
          w.staff,
          { hearingId, sentOn: '2027-04-01' as CivilDate, method: 'certified_mail' },
          signal,
          NOW_0401,
        ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
