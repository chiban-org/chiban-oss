import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordEvents } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { denyRequest } from '@/features/rtk/denial'
import { createRelease } from '@/features/rtk/releases'
import { listRtkRequestPage } from '@/features/rtk/requestList'
import {
  closeRequest,
  logRequest,
  type RtkRequestView,
  rtkRequestView,
} from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import { recordWithholding } from '@/features/rtk/withholdings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { ACKNOWLEDGING_PACK } from '@/test/packs/acknowledgingPack'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { releasableRecord } from '@/test/rtkFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
const RESPONSE_COUNTING = (start: string) =>
  `5 business days after ${start}. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (RSA 21:35 II). Does not move after counting.`
const IF_MISSED =
  'RSA 91-A:4 IV(b) requires the record, a denial, or a written statement of the time reasonably needed within 5 business days. The request shows as overdue.'
let handle: TestDb
let store: ObjectStore
let custodian: Actor
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function logOn(receivedOn: string): Promise<string> {
  const logged = await logRequest(
    handle.db,
    custodian,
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
  return logged.value.requestId
}

type ResponseFields = Omit<Parameters<typeof recordFirstResponse>[3], 'requestId' | 'respondedOn'>

const respond = (requestId: string, on: string, input: ResponseFields) =>
  recordFirstResponse(
    handle.db,
    store,
    custodian,
    { requestId, respondedOn: d(on), ...input },
    signal,
    at(on),
  )

const statement = (statedDate: string): ResponseFields => ({
  kind: 'time_statement',
  timeStatement: { statedDate, delayReason: 'Off-site archive.', costEstimate: [] },
})

async function viewOn(requestId: string, on: string) {
  const view = await rtkRequestView(handle.db, custodian, requestId, d(on), signal)
  if (!view.ok) throw new Error(view.error)
  return parityOf(view.value)
}

function parityOf(view: RtkRequestView) {
  return {
    status: view.status,
    responseDue: view.responseDue,
    statedDue: view.statedDue,
    firstResponseKind: view.firstResponseKind,
    firstResponseOn: view.firstResponseOn,
    followUpOn: view.followUpOn,
    acknowledgedOn: view.acknowledgedOn,
    deniedOn: view.deniedOn,
    timeliness: view.timeliness,
    current: view.current,
  }
}

async function listOn(on: string) {
  const page = await listRtkRequestPage(
    handle.db,
    custodian,
    { filters: {}, limit: 50, offset: 0, today: d(on) },
    signal,
  )
  return page.rows.map((row) => ({ id: row.id, status: row.status, dueOn: row.dueOn }))
}

function responseDue(start: string, due: string, rolledFrom: string | null = null) {
  return {
    ruleKey: 'nh.rtk.response',
    ruleVersion: 1,
    packVersion: expect.any(String),
    startEvent: 'rtk_request_received',
    startDate: start,
    countingMethod: RESPONSE_COUNTING(start),
    due,
    rolledFrom,
    consequence: IF_MISSED,
  }
}

const UNANSWERED = {
  statedDue: null,
  firstResponseKind: null,
  firstResponseOn: null,
  followUpOn: null,
  acknowledgedOn: null,
  deniedOn: null,
}

describe('records requests today, on the NH pack', () => {
  it('logs the four pinned requests with their response dues', async () => {
    const cases = [
      ['2026-10-30', '2026-11-09', 10],
      ['2026-11-02', '2026-11-10', 8],
      ['2026-11-07', '2026-11-16', 9],
      ['2026-11-09', '2026-11-17', 8],
    ] as const
    for (const [received, due, left] of cases) {
      const id = await logOn(received)
      expect(await viewOn(id, received)).toEqual({
        status: 'open',
        responseDue: responseDue(received, due),
        ...UNANSWERED,
        timeliness: { kind: 'running', dueOn: due, daysRemaining: left },
        current: { kind: 'running', dueOn: due, daysRemaining: left },
      })
    }
    expect((await listOn('2026-11-09')).map((row) => row.dueOn)).toEqual([
      '2026-11-09',
      '2026-11-10',
      '2026-11-16',
      '2026-11-17',
    ])
  })

  it('states the time needed and waits for the stated date', async () => {
    const id = await logOn('2026-11-02')
    expect(await respond(id, '2026-11-06', statement('2026-11-30'))).toMatchObject({ ok: true })
    expect(await viewOn(id, '2026-11-06')).toEqual({
      status: 'awaiting_decision',
      responseDue: responseDue('2026-11-02', '2026-11-10'),
      statedDue: {
        ruleKey: 'nh.rtk.stated_time',
        ruleVersion: 1,
        packVersion: expect.any(String),
        startEvent: 'rtk_time_statement',
        startDate: '2026-11-06',
        countingMethod: 'The date the town stated in writing, 2026-11-30. No counting applies.',
        due: '2026-11-30',
        rolledFrom: null,
        consequence: 'The time the town stated has passed without a decision.',
      },
      firstResponseKind: 'time_statement',
      firstResponseOn: '2026-11-06',
      followUpOn: null,
      acknowledgedOn: null,
      deniedOn: null,
      timeliness: { kind: 'responded_on_time', dueOn: '2026-11-10', respondedOn: '2026-11-06' },
      current: { kind: 'running', dueOn: '2026-11-30', daysRemaining: 24 },
    })
    expect(await listOn('2026-11-06')).toEqual([
      { id, status: 'awaiting_decision', dueOn: '2026-11-30' },
    ])
    expect(
      await respond(id, '2026-11-07', {
        kind: 'website_reference',
        websiteUrl: 'https://x.example/a',
      }),
    ).toEqual({
      ok: false,
      error: 'already_responded',
    })
  })

  it('records a late response and closes the due', async () => {
    const id = await logOn('2026-11-07')
    const answer: ResponseFields = {
      kind: 'website_reference',
      websiteUrl: 'https://records.example.org/c',
    }
    expect(await respond(id, '2026-12-04', answer)).toMatchObject({ ok: true })
    expect(await viewOn(id, '2026-12-04')).toMatchObject({
      status: 'responded',
      responseDue: responseDue('2026-11-07', '2026-11-16'),
      statedDue: null,
      timeliness: { kind: 'responded_late', dueOn: '2026-11-16', respondedOn: '2026-12-04' },
      current: null,
    })
    expect(await listOn('2026-12-04')).toEqual([{ id, status: 'responded', dueOn: null }])
    expect(await respond(id, '2026-12-04', { kind: 'denied' })).toEqual({
      ok: false,
      error: 'already_responded',
    })
    expect(
      await denyRequest(
        { db: handle.db, store, actor: custodian, signal, now: at('2026-12-04') },
        { requestId: id, deniedOn: d('2026-12-04') },
      ),
    ).toEqual({ ok: false, error: 'not_awaiting_decision' })
  })

  it('moves an open response due once for an office closure on the due day', async () => {
    const id = await logOn('2026-10-30')
    const added = await addOneOffClosure(
      handle.db,
      admin,
      { closedOn: d('2026-11-09'), reason: 'Storm' },
      signal,
      at('2026-11-02'),
    )
    expect(added).toMatchObject({ ok: true })
    expect((await viewOn(id, '2026-11-02')).responseDue).toEqual({
      ...responseDue('2026-10-30', '2026-11-10'),
      countingMethod: expect.any(String),
    })
    expect(await listOn('2026-11-02')).toEqual([{ id, status: 'open', dueOn: '2026-11-10' }])
  })

  it('moves an open response due for a closure added inside the window', async () => {
    const id = await logOn('2026-10-30')
    await addOneOffClosure(
      handle.db,
      admin,
      { closedOn: d('2026-11-04'), reason: 'Storm' },
      signal,
      at('2026-11-02'),
    )
    expect((await viewOn(id, '2026-11-02')).responseDue.due).toBe('2026-11-10')
    expect((await listOn('2026-11-02'))[0]?.dueOn).toBe('2026-11-10')
  })
})
