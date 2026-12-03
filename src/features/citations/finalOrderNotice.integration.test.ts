import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citationFinalOrders, type FinalNoticeMethod } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf, recordFinalOrderNotice } from '@/features/citations/finalOrders'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let finalOrderId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  const { citationId } = await issuedCitation(handle.db, store, w)
  await handle.db.transaction((tx) =>
    enterDefaultFinalOrders(tx, '2027-03-13' as CivilDate, signal),
  )
  finalOrderId = (await liveFinalOrderOf(handle.db, citationId))?.id ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function notice(sentOn: string, method: FinalNoticeMethod = 'first_class_mail') {
  return recordFinalOrderNotice(
    handle.db,
    store,
    w.staff,
    { finalOrderId, sentOn: sentOn as CivilDate, method },
    signal,
    LATER,
  )
}

describe('notice of a final order', () => {
  it('records the notice and writes the final order document', async () => {
    expect(await notice('2027-03-15')).toEqual(ok(undefined))
    const [order] = await handle.db
      .select()
      .from(citationFinalOrders)
      .where(eq(citationFinalOrders.id, finalOrderId))
    expect(order).toMatchObject({ noticeSentOn: '2027-03-15', noticeMethod: 'first_class_mail' })
    if (order?.documentId === null || order === undefined) throw new Error('no document')
    const text = (
      await pdfWording(await downloadObject(handle.db, store, order.documentId))
    ).replace(/\s+/g, ' ')
    for (const line of [
      'CT-2027-0001',
      'March 13, 2027',
      'No payment or written request for a hearing was received in time.',
      'The citation is a final order.',
    ]) {
      expect(text).toContain(line)
    }
  })

  it('refuses a second notice, a notice before entry and one in the future', async () => {
    expect(await notice('2027-03-12')).toEqual(err('before_entry'))
    expect(await notice('2027-03-21')).toEqual(err('future_date'))
    expect(await notice('2027-03-15')).toEqual(ok(undefined))
    expect(await notice('2027-03-16')).toEqual(err('already_noticed'))
  })
})
