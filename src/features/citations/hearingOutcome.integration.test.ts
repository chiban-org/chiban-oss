import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citationHearings, citations, enforcementFines } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import {
  liveFinalOrderOf,
  recordCitationAppeal,
  recordRemedyResult,
} from '@/features/citations/finalOrders'
import { type HearingResult, recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { withdrawCitation } from '@/features/citations/responses'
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
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW_0401 = new Date('2027-04-01T16:00:00Z')
const NOW_0412 = new Date('2027-04-12T16:00:00Z')
const NOW_0413 = new Date('2027-04-13T20:00:00Z')
const NOW_0520 = new Date('2027-05-20T16:00:00Z')
const UPHELD: HearingResult = {
  appeared: true,
  outcome: 'upheld',
  findings: 'Cars were parked in the front yard on March 4, 2027.',
  orderIssuedOn: d('2027-04-13'),
  fineCents: 20000,
  remedy: null,
}
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let caseId = ''
let citationId = ''
let meetingId = ''
let hearingId = ''

async function scheduledHearing(id: string): Promise<string> {
  const scheduled = await scheduleCitationHearing(
    handle.db,
    w.staff,
    { citationId: id, meetingId },
    signal,
    NOW_0401,
  )
  if (!scheduled.ok) throw new Error(scheduled.error)
  return scheduled.value.hearingId
}

function notice(id: string, sentOn: string) {
  return recordCitationHearingNotice(
    handle.db,
    w.staff,
    { hearingId: id, sentOn: d(sentOn), method: 'certified_mail' },
    signal,
    NOW_0413,
  )
}

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ caseId, citationId } = await requestedCitation(handle.db, store, w))
  meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
  hearingId = await scheduledHearing(citationId)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function hold(result: HearingResult, now = NOW_0413, id = hearingId) {
  return recordCitationHearing(handle.db, store, w.staff, { hearingId: id, result }, signal, now)
}

async function finesOf(id: string) {
  return await handle.db
    .select()
    .from(enforcementFines)
    .where(eq(enforcementFines.caseId, id))
    .orderBy(asc(enforcementFines.createdAt))
}

async function liveOrder(id = citationId) {
  const order = await liveFinalOrderOf(handle.db, id)
  if (order === null) throw new Error('no final order')
  return order
}

describe('holding a citation hearing', () => {
  it('upholds with a fine and opens the 30-day court window', async () => {
    await notice(hearingId, '2027-04-02')
    expect((await hold(UPHELD)).ok).toBe(true)
    const order = await liveOrder()
    expect(order).toMatchObject({
      kind: 'hearing_upheld',
      enteredOn: '2027-04-13',
      appealWaived: false,
      fineCents: 20000,
    })
    expect(order.appealDue).toMatchObject({
      ruleKey: 'xx.enf.citation_appeal',
      startEvent: 'final_order_entered',
      due: '2027-05-13',
    })
    expect((await finesOf(caseId)).map((f) => [f.amountCents, f.imposedOn])).toEqual([
      [20000, '2027-04-13'],
    ])
    const [cited] = await handle.db.select().from(citations).where(eq(citations.id, citationId))
    expect(cited?.status).toBe('final_order')
    const [heard] = await handle.db
      .select()
      .from(citationHearings)
      .where(eq(citationHearings.id, hearingId))
    expect(heard).toMatchObject({ status: 'held', appeared: true })
    if (order.documentId === null) throw new Error('no document')
    const text = (
      await pdfWording(await downloadObject(handle.db, store, order.documentId))
    ).replace(/\s+/g, ' ')
    expect(text).toContain('You may appeal to the Vellmora court within 30 days.')
    expect(text).toContain('The citation is upheld.')
  })

  it('refuses a fine over the contested maximum and an order with nothing in it', async () => {
    await notice(hearingId, '2027-04-02')
    expect(await hold({ ...UPHELD, fineCents: 25001 })).toEqual(err('fine_over_maximum'))
    expect(await hold({ ...UPHELD, fineCents: null, remedy: null })).toEqual(err('nothing_ordered'))
    expect(await hold({ ...UPHELD, findings: ' ' })).toEqual(err('findings_required'))
    expect(await hold({ ...UPHELD, orderIssuedOn: d('2027-04-12') })).toEqual(
      err('order_before_hearing'),
    )
    expect(
      await hold({
        ...UPHELD,
        fineCents: null,
        remedy: { text: 'Move the cars.', dueOn: d('2027-04-10'), fineIfNotRemediedCents: null },
      }),
    ).toEqual(err('remedy_due_before_order'))
  })

  it('dismisses with findings and no fine', async () => {
    await notice(hearingId, '2027-04-02')
    const dismissed: HearingResult = {
      appeared: true,
      outcome: 'dismissed',
      findings: 'The cars were on the driveway.',
      orderIssuedOn: d('2027-04-14'),
    }
    expect((await hold(dismissed, new Date('2027-04-14T16:00:00Z'))).ok).toBe(true)
    const order = await liveOrder()
    expect(order).toMatchObject({
      kind: 'hearing_dismissed',
      enteredOn: '2027-04-14',
      fineCents: null,
      appealWaived: false,
      findings: 'The cars were on the driveway.',
    })
    expect(order.appealDue?.due).toBe('2027-05-14')
    expect(await finesOf(caseId)).toEqual([])
  })

  it('makes non-appearance a final order with the appeal waived, only after a timely notice', async () => {
    expect(await hold({ appeared: false })).toEqual(err('notice_missing'))
    await notice(hearingId, '2027-04-07')
    expect(await hold({ appeared: false })).toEqual(err('notice_late'))
    const other = await requestedCitation(handle.db, store, w)
    const otherHearing = await scheduledHearing(other.citationId)
    await notice(otherHearing, '2027-04-06')
    expect((await hold({ appeared: false }, NOW_0413, otherHearing)).ok).toBe(true)
    expect(await liveOrder(other.citationId)).toMatchObject({
      kind: 'default_no_appearance',
      enteredOn: '2027-04-13',
      appealWaived: true,
      appealDue: null,
      fineCents: 5000,
    })
    expect((await finesOf(other.caseId)).map((f) => f.amountCents)).toEqual([5000])
  })

  it('records a remedy missed after its date as the conditional fine', async () => {
    await notice(hearingId, '2027-04-02')
    const remedy = { text: 'Move the cars.', dueOn: d('2027-05-01'), fineIfNotRemediedCents: 10000 }
    expect((await hold({ ...UPHELD, fineCents: null, remedy })).ok).toBe(true)
    const order = await liveOrder()
    const result = (remedied: boolean, on: string) =>
      recordRemedyResult(
        handle.db,
        w.staff,
        { finalOrderId: order.id, remedied, on: d(on) },
        signal,
        NOW_0520,
      )
    expect(await result(false, '2027-05-01')).toEqual(err('before_due'))
    expect(await result(false, '2027-05-02')).toEqual(ok(undefined))
    expect((await finesOf(caseId)).map((f) => [f.amountCents, f.imposedOn])).toEqual([
      [10000, '2027-05-02'],
    ])
    expect(await result(true, '2027-05-03')).toEqual(err('already_recorded'))
  })

  it('records an appeal and refuses one from a default order', async () => {
    await notice(hearingId, '2027-04-02')
    await hold(UPHELD)
    const other = await requestedCitation(handle.db, store, w)
    const otherHearing = await scheduledHearing(other.citationId)
    await notice(otherHearing, '2027-04-02')
    await hold(UPHELD, NOW_0413, otherHearing)
    const appeal = (finalOrderId: string, filedOn: string) =>
      recordCitationAppeal(
        handle.db,
        w.staff,
        { finalOrderId, filedOn: d(filedOn) },
        signal,
        NOW_0520,
      )
    expect(await appeal((await liveOrder()).id, '2027-05-13')).toEqual(ok({ untimely: false }))
    expect(await appeal((await liveOrder(other.citationId)).id, '2027-05-14')).toEqual(
      ok({ untimely: true }),
    )
    expect(await appeal((await liveOrder()).id, '2027-05-14')).toEqual(err('already_recorded'))
    const silent = await issuedCitation(handle.db, store, w)
    await handle.db.transaction((tx) => enterDefaultFinalOrders(tx, d('2027-03-13'), signal))
    expect(await appeal((await liveOrder(silent.citationId)).id, '2027-03-20')).toEqual(
      err('appeal_waived'),
    )
  })

  it('refuses a hearing before the meeting date', async () => {
    await notice(hearingId, '2027-04-02')
    expect(await hold(UPHELD, NOW_0412)).toEqual(err('meeting_not_reached'))
  })

  it('refuses to hold the hearing of a withdrawn citation', async () => {
    await notice(hearingId, '2027-04-02')
    const withdrawn = await withdrawCitation(
      handle.db,
      w.staff,
      { citationId, reason: 'Issued in error.' },
      signal,
    )
    expect(withdrawn.ok).toBe(true)
    expect(await hold(UPHELD)).toEqual(err('not_awaiting_hearing'))
    expect(await liveFinalOrderOf(handle.db, citationId)).toBeNull()
  })
})
