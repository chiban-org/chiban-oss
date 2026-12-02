import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations, enforcementFines } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { issueCitation } from '@/features/citations/issue'
import { recordCitationResponse, withdrawCitation } from '@/features/citations/responses'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  issuedCitation,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let caseId = ''
let citationId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ caseId, citationId } = await issuedCitation(handle.db, store, w))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function sweep(today: string) {
  return await handle.db.transaction((tx) => enterDefaultFinalOrders(tx, d(today), signal))
}

async function citationRow(id: string) {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, id))
  if (row === undefined) throw new Error('no citation')
  return row
}

async function finesOf(id: string) {
  return await handle.db
    .select()
    .from(enforcementFines)
    .where(eq(enforcementFines.caseId, id))
    .orderBy(asc(enforcementFines.createdAt))
}

function respond(kind: 'paid' | 'hearing_requested', receivedOn: string, id = citationId) {
  return recordCitationResponse(
    handle.db,
    w.staff,
    { citationId: id, kind, receivedOn: d(receivedOn) },
    signal,
    LATER,
  )
}

async function anotherCitation(): Promise<string> {
  const { caseId: other, findingId } = await caseWithFinding(handle.db, w)
  const issued = await issueCitation(
    handle.db,
    store,
    w.staff,
    validInput(other, findingId, w.entryId),
    signal,
    CITATION_NOW,
  )
  if (!issued.ok) throw new Error(issued.error)
  return issued.value.citationId
}

describe('final orders by silence', () => {
  it('makes the citation a final order the day after the seventh day, with the appeal waived', async () => {
    expect(await sweep('2027-03-12')).toEqual({ entered: [], failures: [] })
    expect(await sweep('2027-03-13')).toEqual({ entered: [citationId], failures: [] })
    const order = await liveFinalOrderOf(handle.db, citationId)
    expect(order).toMatchObject({
      kind: 'default_no_response',
      enteredOn: '2027-03-13',
      appealWaived: true,
      appealDue: null,
      noticeSentOn: null,
      enteredBy: null,
    })
    expect((await citationRow(citationId)).status).toBe('final_order')
    expect(
      (await finesOf(caseId)).map((f) => [f.citationId, f.amountCents, f.imposedOn, f.recordedBy]),
    ).toEqual([[citationId, 5000, '2027-03-13', null]])
    expect(await sweep('2027-03-14')).toEqual({ entered: [], failures: [] })
  })

  it('leaves paid, requested and withdrawn citations alone', async () => {
    const requested = await anotherCitation()
    const withdrawn = await anotherCitation()
    expect(await respond('paid', '2027-03-09')).toEqual(ok({ supersededFinalOrderId: null }))
    expect(await respond('hearing_requested', '2027-03-10', requested)).toEqual(
      ok({ supersededFinalOrderId: null }),
    )
    expect(
      await withdrawCitation(
        handle.db,
        w.staff,
        { citationId: withdrawn, reason: 'Wrong address.' },
        signal,
      ),
    ).toEqual(ok(undefined))
    expect(await sweep('2027-03-20')).toEqual({ entered: [], failures: [] })
    for (const id of [citationId, requested, withdrawn]) {
      expect(await liveFinalOrderOf(handle.db, id)).toBeNull()
    }
  })

  it('fires through the daily job', async () => {
    const run = await runJob(handle.db, clocksDailyJob, { today: d('2027-03-13') }, signal)
    expect(run.ok).toBe(true)
    expect((await citationRow(citationId)).status).toBe('final_order')
  })

  it('lets a timely response entered late supersede the default order', async () => {
    await sweep('2027-03-13')
    const orderId = (await liveFinalOrderOf(handle.db, citationId))?.id
    expect(await respond('hearing_requested', '2027-03-11')).toEqual(
      ok({ supersededFinalOrderId: orderId }),
    )
    expect(await liveFinalOrderOf(handle.db, citationId)).toBeNull()
    expect(await finesOf(caseId)).toEqual([])
    expect((await citationRow(citationId)).status).toBe('hearing_requested')
  })

  it('refuses a late response after the default order', async () => {
    await sweep('2027-03-13')
    expect(await respond('paid', '2027-03-13')).toEqual(err('late'))
  })

  it('refuses that late entry once the default fine has a payment', async () => {
    await sweep('2027-03-13')
    const [fine] = await finesOf(caseId)
    if (fine === undefined) throw new Error('no fine')
    const paid = await recordCounterPayment(
      handle.db,
      w.finance,
      {
        method: 'cash',
        amountCents: 1000,
        payerName: 'Robin Renter',
        allocations: [{ targetKind: 'fine', fineId: fine.id, amountCents: 1000 }],
      },
      signal,
      LATER,
    )
    expect(paid.ok).toBe(true)
    expect(await respond('paid', '2027-03-11')).toEqual(err('default_fine_paid'))
    expect((await liveFinalOrderOf(handle.db, citationId))?.kind).toBe('default_no_response')
  })
})
