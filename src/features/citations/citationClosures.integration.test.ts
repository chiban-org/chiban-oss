import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, citations } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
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
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let w: CitationWorld

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function close(on: string, now: string) {
  const closed = await addOneOffClosure(
    handle.db,
    w.admin,
    { closedOn: d(on), reason: 'Storm' },
    signal,
    new Date(now),
  )
  if (!closed.ok) throw new Error(JSON.stringify(closed.error))
  return closed.value
}

async function dueOf(id: string): Promise<string | undefined> {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, id))
  return row?.responseDue.due
}

describe('a town closure added while a citation response is open', () => {
  it('moves a calendar-day response due on the closed day, so the sweep waits', async () => {
    const { citationId } = await issuedCitation(handle.db, store, w)
    expect(await dueOf(citationId)).toBe('2027-03-12')
    await close('2027-03-12', '2027-03-08T15:00:00Z')
    expect(await dueOf(citationId)).toBe('2027-03-15')
    const sweep = await handle.db.transaction((tx) =>
      enterDefaultFinalOrders(tx, d('2027-03-13'), signal),
    )
    expect(sweep.entered).toEqual([])
    const moves = await handle.db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.action, 'subject_due.office_closure'), eq(auditLog.entityId, citationId)),
      )
    expect(moves).toHaveLength(1)
  })

  it('moves a business-day response by recounting in business days', async () => {
    await publishLocalOptions(handle.db, w.admin, {
      ...XX_CITATION_OPTIONS_ON,
      'xx.citation_business_days': true,
    })
    const { citationId } = await issuedCitation(handle.db, store, w)
    expect(await dueOf(citationId)).toBe('2027-03-16')
    await close('2027-03-16', '2027-03-08T15:00:00Z')
    expect(await dueOf(citationId)).toBe('2027-03-17')
  })
})

describe('the District Court appeal window of a hearing order', () => {
  it('does not move for a town closure on its last day', async () => {
    await close('2027-05-13', '2027-03-20T15:00:00Z')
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
    const hearingId = scheduled.value.hearingId
    await recordCitationHearingNotice(
      handle.db,
      w.staff,
      { hearingId, sentOn: d('2027-04-02'), method: 'certified_mail' },
      signal,
      new Date('2027-04-02T16:00:00Z'),
    )
    const held = await recordCitationHearing(
      handle.db,
      store,
      w.staff,
      {
        hearingId,
        result: {
          appeared: true,
          outcome: 'upheld',
          findings: 'Cars were parked in the front yard.',
          orderIssuedOn: d('2027-04-13'),
          fineCents: 20000,
          remedy: null,
        },
      },
      signal,
      new Date('2027-04-14T16:00:00Z'),
    )
    expect(held.ok).toBe(true)
    expect((await liveFinalOrderOf(handle.db, citationId))?.appealDue?.due).toBe('2027-05-13')
  })
})
