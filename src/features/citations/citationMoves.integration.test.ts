import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citationFinalOrders, enforcementCases, enforcementFines } from '@/db/schema'
import { liveFinalOrderOf, recordFinalOrderNotice } from '@/features/citations/finalOrders'
import { scheduleCitationHearing } from '@/features/citations/hearings'
import { recordCitationResponse } from '@/features/citations/responses'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  enterDefaults,
  issuedCitation,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { postAction, postMoveForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { citationResponseAction } = await import('@/app/(staff)/staff/enforcement/citationActions')

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let c: CaseRef
let caseRef: CaseRef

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

async function caseVersion(): Promise<number> {
  const [row] = await handle.db
    .select({ rowVersion: enforcementCases.rowVersion })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseRef.id))
  return row?.rowVersion ?? 0
}

async function closeTheCase() {
  for (const purpose of ['resolve', 'close'] as const) {
    const moved = await moveEnforcementCase(
      handle.db,
      w.staff,
      { caseId: caseRef.id, purpose, reason: 'Done.', expectedRowVersion: await caseVersion() },
      signal,
      at('2027-03-20'),
    )
    if (!moved.ok) throw new Error(moved.error)
  }
}

async function defaultedAndClosed() {
  const issued = await issuedCitation(handle.db, store, w)
  c = { kind: 'citation', id: issued.citationId }
  caseRef = { kind: 'enforcement_case', id: issued.caseId }
  await enterDefaults(handle.db, '2027-03-13')
  const order = await liveFinalOrderOf(handle.db, c.id)
  const noticed = await recordFinalOrderNotice(
    handle.db,
    store,
    w.staff,
    { finalOrderId: order?.id ?? '', sentOn: d('2027-03-15'), method: 'first_class_mail' },
    signal,
    at('2027-03-15'),
  )
  if (!noticed.ok) throw new Error(noticed.error)
  await closeTheCase()
}

const finalOrdersOf = (ref: CaseRef) =>
  handle.db
    .select()
    .from(citationFinalOrders)
    .where(eq(citationFinalOrders.citationId, ref.id))
    .orderBy(asc(citationFinalOrders.createdAt))

const finesOf = (ref: CaseRef) =>
  handle.db.select().from(enforcementFines).where(eq(enforcementFines.citationId, ref.id))

const lastMoveOf = async (ref: CaseRef) => (await caseTransitionsFor(handle.db, ref)).at(-1)

const respond = (kind: 'paid' | 'hearing_requested', receivedOn: string) =>
  recordCitationResponse(
    handle.db,
    w.staff,
    { citationId: c.id, kind, receivedOn: d(receivedOn) },
    signal,
    at('2027-03-21'),
  )

describe('a late entry of a timely response', () => {
  beforeEach(defaultedAndClosed)

  it('supersedes the default through the response form and reopens the case', async () => {
    expect(
      await postAction(
        handle.db,
        w.staff,
        citationResponseAction,
        { citationId: c.id, kind: 'hearing_requested', receivedOn: '2027-03-11' },
        at('2027-03-21'),
      ),
    ).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, c)).toMatchObject({ state: 'hearing_requested' })
    expect(await lastMoveOf(c)).toMatchObject({
      transitionKey: 'respond_late',
      effectiveOn: '2027-03-11',
    })
    expect(await finalOrdersOf(c)).toEqual([
      expect.objectContaining({ kind: 'default_no_response', supersededAt: expect.any(Date) }),
    ])
    expect(await finesOf(c)).toEqual([])
    expect(await loadCaseRow(handle.db, caseRef)).toMatchObject({ state: 'violation_found' })
    const [kase] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseRef.id))
    expect(kase?.closedOn).toBeNull()
  })

  it('refuses a response dated after the due', async () =>
    expect(await respond('paid', '2027-03-13')).toMatchObject({ error: 'late' }))

  it('refuses to supersede a default whose fine is paid', async () => {
    const [fine] = await finesOf(c)
    const paid = await recordCounterPayment(
      handle.db,
      w.finance,
      {
        method: 'cash',
        amountCents: 1000,
        payerName: 'Robin Renter',
        allocations: [{ targetKind: 'fine', fineId: fine?.id ?? '', amountCents: 1000 }],
      },
      signal,
      at('2027-03-21'),
    )
    expect(paid.ok).toBe(true)
    expect(await respond('paid', '2027-03-11')).toMatchObject({ error: 'default_fine_paid' })
  })

  it('locks the case before the citation', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      caseRef,
      () => respond('paid', '2027-03-11'),
      (tx) => skipLockedRows(tx, c),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
  })
})

describe('citation moves on the generic action', () => {
  it('refuses each owned citation move, and records the response on the citation lifecycle', async () => {
    const issued = await issuedCitation(handle.db, store, w)
    c = { kind: 'citation', id: issued.citationId }
    for (const key of ['respond', 'schedule_hearing', 'enter_order', 'withdraw']) {
      const posted = await postMoveForm(handle.db, w.staff, {
        ref: c,
        transitionKey: key,
        rowVersion: 1,
        values: { acted_on: '2027-03-08', outcome: 'paid' },
        now: at('2027-03-08'),
      })
      expect(posted).toMatchObject({ ok: false })
    }
    expect((await respond('paid', '2027-03-09')).ok).toBe(true)
    expect(await lastMoveOf(c)).toMatchObject({
      transitionKey: 'respond',
      effectiveOn: '2027-03-09',
    })
  })

  it('waits for an office closure edit before it schedules a hearing', async () => {
    const requested = await requestedCitation(handle.db, store, w)
    const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-14')
    const ref: CaseRef = { kind: 'citation', id: requested.citationId }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      scheduleCitationHearing(
        handle.db,
        w.staff,
        { citationId: requested.citationId, meetingId },
        signal,
        at('2027-03-20'),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(await lastMoveOf(ref)).toMatchObject({ transitionKey: 'schedule_hearing' })
  })
})
