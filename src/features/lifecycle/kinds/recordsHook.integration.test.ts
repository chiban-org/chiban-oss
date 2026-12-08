import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { resetOnlineRequestLimits, submitOnlineRequest } from '@/features/rtk/onlineRequest'
import { createRelease } from '@/features/rtk/releases'
import { listRtkRequestPage } from '@/features/rtk/requestList'
import { closeRequest, logRequest, rtkRequestView } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { postAction, postMoveForm } from '@/test/panelForm'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { releasableRecord } from '@/test/rtkFixtures'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const { firstResponseAction } = await import('@/app/(staff)/staff/records/requests/actions')
const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
const TODAY_FIRST_REQUEST_DUE = {
  ruleKey: 'nh.rtk.response',
  ruleVersion: 1,
  packVersion: '0.18.0',
  startEvent: 'rtk_request_received',
  startDate: '2026-10-30',
  countingMethod:
    '5 business days after 2026-10-30. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (RSA 21:35 II). Does not move after counting.',
  due: '2026-11-09',
  rolledFrom: null,
  consequence:
    'RSA 91-A:4 IV(b) requires the record, a denial, or a written statement of the time reasonably needed within 5 business days. The request shows as overdue.',
}
const TODAY_CLOSURE_DUE = '2026-11-10'
const TODAY_FOLLOW_UP_ERROR = 'already_responded'
let handle: TestDb
let store: ObjectStore
let staff: Actor
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  stores.current = store
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db, 'records_custodian')
  admin = await staffActor(handle.db, 'admin')
  resetOnlineRequestLimits()
})
afterEach(async () => {
  await handle.drop()
})

async function logNhRequest(receivedOn: string): Promise<CaseRef> {
  const logged = await logRequest(
    handle.db,
    staff,
    {
      receivedOn: d(receivedOn),
      receivedVia: 'email',
      requesterName: 'Rowan',
      description: 'Minutes',
    },
    signal,
    at(receivedOn),
  )
  if (!logged.ok) throw new Error(logged.error)
  return { kind: 'records_request', id: logged.value.requestId }
}

async function clockOf(ref: CaseRef, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)),
    )
  return row
}

const caseRowOf = (ref: CaseRef) => loadCaseRow(handle.db, ref)

const respondOn = (ref: CaseRef, kind: string, on: string, more: Record<string, unknown> = {}) =>
  recordFirstResponse(
    handle.db,
    store,
    staff,
    { requestId: ref.id, kind, respondedOn: d(on), ...more } as Parameters<
      typeof recordFirstResponse
    >[3],
    signal,
    at(on),
  )

function timeStatementForm(ref: CaseRef, on: string, statedDate: string): Record<string, string> {
  return {
    requestId: ref.id,
    kind: 'time_statement',
    respondedOn: on,
    statedDate,
    delayReason: 'The records are in the off-site archive.',
  }
}

async function requestListRows(actor: Actor, on: string) {
  return (
    await listRtkRequestPage(
      handle.db,
      actor,
      { filters: {}, limit: 50, offset: 0, today: d(on) },
      signal,
    )
  ).rows
}

describe('records requests on pack lifecycles', () => {
  it('starts the response clock at intake with the same due', async () => {
    const r = await logNhRequest('2026-10-30')
    expect(await clockOf(r, 'nh.rtk.response')).toMatchObject({
      caseKind: 'records_request',
      startDate: '2026-10-30',
      currentDue: '2026-11-09',
      lengthUnit: 'business_days',
      status: 'running',
    })
    const view = await rtkRequestView(handle.db, staff, r.id, d('2026-10-30'), signal)
    expect(view.ok && view.value.responseDue).toEqual(TODAY_FIRST_REQUEST_DUE)
  })

  it('meets the response clock and starts the stated-time clock on a time statement recorded through the response form', async () => {
    const r = await logNhRequest('2026-11-02')
    expect(
      await postAction(
        handle.db,
        staff,
        firstResponseAction,
        timeStatementForm(r, '2026-11-06', '2026-11-30'),
        at('2026-11-06'),
      ),
    ).toMatchObject({ ok: true })
    expect(await caseRowOf(r)).toMatchObject({ state: 'awaiting_decision' })
    expect(await clockOf(r, 'nh.rtk.response')).toMatchObject({
      status: 'met',
      metOn: '2026-11-06',
    })
    expect(await clockOf(r, 'nh.rtk.stated_time')).toMatchObject({
      currentDue: '2026-11-30',
      status: 'running',
    })
  })

  it('moves the response clock once when an office closure covers the due', async () => {
    const r = await logNhRequest('2026-10-30')
    await addOneOffClosure(
      handle.db,
      admin,
      { closedOn: d('2026-11-09'), reason: 'Storm' },
      signal,
      at('2026-11-02'),
    )
    expect(await clockOf(r, 'nh.rtk.response')).toMatchObject({ currentDue: TODAY_CLOSURE_DUE })
    expect((await requestListRows(staff, '2026-11-02')).map((row) => row.dueOn)).toEqual([
      TODAY_CLOSURE_DUE,
    ])
  })

  it('allows a follow-up only after an acknowledgement', async () => {
    const r = await logNhRequest('2026-10-30')
    await respondOn(r, 'website_reference', '2026-11-04', { websiteUrl: 'https://x.example/a' })
    expect(await respondOn(r, 'denied', '2026-11-05')).toEqual({
      ok: false,
      error: TODAY_FOLLOW_UP_ERROR,
    })
    const followUp = await handle.db.transaction((tx) =>
      moveCase(
        tx,
        staff,
        { case: r, purpose: 'respond', outcome: 'denied', effectiveOn: d('2026-11-05') },
        signal,
        at('2026-11-05'),
      ),
    )
    expect(followUp.ok).toBe(false)
  })

  it('refuses each records move on the generic action', async () => {
    for (const key of ['respond', 'release', 'deny', 'close', 'withdraw']) {
      const r = await logNhRequest('2026-10-30')
      const row = await caseRowOf(r)
      expect(
        await postMoveForm(handle.db, staff, {
          ref: r,
          transitionKey: key,
          rowVersion: row?.rowVersion ?? 0,
          values: { acted_on: '2026-11-02' },
          now: at('2026-11-02'),
        }),
      ).toMatchObject({ ok: false })
      expect(await caseRowOf(r)).toMatchObject({ state: 'open' })
    }
  })

  it('records the response move against the request with the custodian capability', async () => {
    const r = await logNhRequest('2026-10-30')
    await respondOn(r, 'website_reference', '2026-11-04', { websiteUrl: 'https://x.example/a' })
    expect(await caseRowOf(r)).toMatchObject({ state: 'responded', stateCategory: 'decided' })
    expect(await clockOf(r, 'nh.rtk.response')).toMatchObject({
      status: 'met',
      metOn: '2026-11-04',
    })
  })
})

describe('records request entry points take the closure lock first', () => {
  it('waits for an office closure edit before it records a response', async () => {
    const r = await logNhRequest('2026-10-30')
    const race = await closureLockFirst(handle.db, r, () =>
      respondOn(r, 'website_reference', '2026-11-04', { websiteUrl: 'https://x.example/a' }),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits before it records a release', async () => {
    const r = await logNhRequest('2026-10-30')
    const record = await releasableRecord(handle.db, store, staff, r.id)
    const race = await closureLockFirst(handle.db, r, () =>
      createRelease(
        handle.db,
        store,
        createMemoryTransport(),
        staff,
        {
          requestId: r.id,
          releasedOn: d('2026-11-04'),
          method: 'paper',
          items: [{ documentId: record.documentId, approvalId: record.approvalId }],
        },
        signal,
        at('2026-11-04'),
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits before it closes a request', async () => {
    const r = await logNhRequest('2026-10-30')
    const row = await caseRowOf(r)
    const race = await closureLockFirst(handle.db, r, () =>
      closeRequest(
        handle.db,
        staff,
        { requestId: r.id, to: 'closed', expectedRowVersion: row?.rowVersion ?? 0 },
        signal,
        at('2026-11-04'),
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits before it logs an online request', async () => {
    const race = await closureLockFirst(handle.db, null, () =>
      submitOnlineRequest(
        { db: handle.db, mail: createMemoryTransport(), signal, now: at('2026-11-04') },
        { email: 'r@example.test', description: 'Minutes', clientKey: 'c' },
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect(race.waited).toBe('blocked')
  })
})
