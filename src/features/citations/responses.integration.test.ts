import { randomUUID } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations, enforcementFines } from '@/db/schema'
import { recordCitationResponse, withdrawCitation } from '@/features/citations/responses'
import { fineDueCents } from '@/features/ledger/fineDue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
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

async function respond(kind: 'paid' | 'hearing_requested', receivedOn: string) {
  return await recordCitationResponse(
    handle.db,
    w.staff,
    { citationId, kind, receivedOn: receivedOn as CivilDate },
    signal,
    LATER,
  )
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

describe('citation responses', () => {
  it('records a payment as a citation fine of the uncontested amount', async () => {
    expect(await respond('paid', '2027-03-09')).toEqual(ok({ supersededFinalOrderId: null }))
    expect(await citationRow(citationId)).toMatchObject({
      status: 'paid',
      responseKind: 'paid',
      responseReceivedOn: '2027-03-09',
    })
    const [fine] = await finesOf(caseId)
    expect(fine).toMatchObject({
      citationId,
      amountCents: 5000,
      imposedOn: '2027-03-09',
      court: null,
      docket: null,
      judgmentStepId: null,
      counselOutcomeId: null,
      recordedBy: w.staff.userId,
    })
    if (fine === undefined) throw new Error('no fine')
    expect(await fineDueCents(handle.db, fine.id)).toBe(5000)
  })

  it('records a written hearing request', async () => {
    expect(await respond('hearing_requested', '2027-03-12')).toEqual(
      ok({ supersededFinalOrderId: null }),
    )
    expect((await citationRow(citationId)).status).toBe('hearing_requested')
    expect(await finesOf(caseId)).toEqual([])
  })

  it('refuses a response after the seventh day, before issue or in the future', async () => {
    expect(await respond('paid', '2027-03-13')).toEqual(err('late'))
    expect(await respond('paid', '2027-03-04')).toEqual(err('before_issue'))
    expect(await respond('paid', '2027-03-21')).toEqual(err('future_date'))
  })

  it('refuses a second response and a withdrawal without a reason', async () => {
    await respond('hearing_requested', '2027-03-10')
    expect(await respond('paid', '2027-03-11')).toEqual(err('not_open'))
    expect(await withdrawCitation(handle.db, w.staff, { citationId, reason: ' ' }, signal)).toEqual(
      err('reason_required'),
    )
  })

  it('withdraws an open citation once, with its reason', async () => {
    const input = { citationId, reason: 'Issued to the wrong person.' }
    expect(await withdrawCitation(handle.db, w.staff, input, signal)).toEqual(ok(undefined))
    expect(await citationRow(citationId)).toMatchObject({
      status: 'withdrawn',
      withdrawnReason: 'Issued to the wrong person.',
    })
    expect(await withdrawCitation(handle.db, w.staff, input, signal)).toEqual(err('not_open'))
    expect(await respond('paid', '2027-03-09')).toEqual(err('not_open'))
  })

  it('keeps the one-basis check for court fines', async () => {
    await expect(
      handle.db.insert(enforcementFines).values({
        caseId,
        kind: 'civil_penalty',
        amountCents: 100,
        imposedOn: '2027-03-09',
        court: 'Court',
        docket: '1',
        recordedBy: w.staff.userId,
      }),
    ).rejects.toMatchObject({ cause: { constraint: 'enforcement_fines_one_basis' } })
    await expect(
      handle.db.insert(enforcementFines).values({
        caseId,
        kind: 'civil_penalty',
        amountCents: 100,
        imposedOn: '2027-03-09',
        judgmentStepId: randomUUID(),
        recordedBy: w.staff.userId,
      }),
    ).rejects.toMatchObject({ cause: { constraint: 'enforcement_fines_court_named' } })
    await expect(
      handle.db.insert(enforcementFines).values({
        caseId,
        kind: 'civil_penalty',
        amountCents: 100,
        imposedOn: '2027-03-09',
        judgmentStepId: randomUUID(),
        court: 'Court',
        docket: '1',
      }),
    ).rejects.toMatchObject({ cause: { constraint: 'enforcement_fines_recorder' } })
  })
})
