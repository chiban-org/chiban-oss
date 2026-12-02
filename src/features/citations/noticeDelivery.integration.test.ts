import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf, recordFinalOrderNotice } from '@/features/citations/finalOrders'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { FINAL_NOTICE_METHOD_LABELS } from '@/features/citations/labels'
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

describe('notice left at the home', () => {
  it('needs confirmation of an adult resident told what it says on a final order', async () => {
    const { citationId } = await issuedCitation(handle.db, store, w)
    await handle.db.transaction((tx) => enterDefaultFinalOrders(tx, d('2027-03-13'), signal))
    const finalOrderId = (await liveFinalOrderOf(handle.db, citationId))?.id ?? ''
    const LATER = new Date('2027-03-20T17:00:00Z')
    const notice = (residentInformed?: boolean) =>
      recordFinalOrderNotice(
        handle.db,
        store,
        w.staff,
        { finalOrderId, sentOn: d('2027-03-15'), method: 'left_at_residence', residentInformed },
        signal,
        LATER,
      )
    expect(await notice()).toEqual(err('resident_not_confirmed'))
    expect(await notice(true)).toEqual(ok(undefined))
  })

  it('needs the same confirmation on a hearing notice', async () => {
    const { citationId } = await requestedCitation(handle.db, store, w)
    const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
    const NOW = new Date('2027-04-01T16:00:00Z')
    const scheduled = await scheduleCitationHearing(
      handle.db,
      w.staff,
      { citationId, meetingId },
      signal,
      NOW,
    )
    const hearingId = scheduled.ok ? scheduled.value.hearingId : ''
    const notice = (residentInformed?: boolean) =>
      recordCitationHearingNotice(
        handle.db,
        w.staff,
        { hearingId, sentOn: d('2027-04-01'), method: 'left_at_residence', residentInformed },
        signal,
        NOW,
      )
    expect(await notice()).toEqual(err('resident_not_confirmed'))
    expect(await notice(true)).toEqual(ok({ timely: true }))
  })
})

describe('notice method labels', () => {
  it('state the statutory conditions', () => {
    expect(FINAL_NOTICE_METHOD_LABELS.certified_mail).toBe(
      'Certified mail, return receipt requested',
    )
    expect(FINAL_NOTICE_METHOD_LABELS.left_at_residence).toBe(
      "Left at the person's home with a resident 18 or older who was told what it says",
    )
  })
})
