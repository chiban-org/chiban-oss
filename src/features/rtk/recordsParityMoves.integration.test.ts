import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog } from '@/db/schema'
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
let handle: TestDb
let store: ObjectStore
let custodian: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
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

async function release(requestId: string, on: string) {
  const record = await releasableRecord(handle.db, store, custodian, requestId)
  return await createRelease(
    handle.db,
    store,
    createMemoryTransport(),
    custodian,
    {
      requestId,
      releasedOn: d(on),
      method: 'paper',
      items: [{ documentId: record.documentId, approvalId: record.approvalId }],
    },
    signal,
    at(on),
  )
}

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

describe('records request moves today, on the NH pack', () => {
  it('releases, denies and closes as today', async () => {
    const first = await logOn('2026-11-02')
    expect(await release(first, '2026-11-04')).toMatchObject({ ok: true })
    expect(await viewOn(first, '2026-11-04')).toMatchObject({
      status: 'responded',
      firstResponseKind: 'made_available',
      firstResponseOn: '2026-11-04',
      current: null,
    })
    expect(await release(first, '2026-11-05')).toMatchObject({ ok: true })
    expect((await viewOn(first, '2026-11-05')).status).toBe('responded')
    const second = await logOn('2026-11-02')
    await respond(second, '2026-11-03', statement('2026-11-20'))
    await recordWithholding(
      handle.db,
      custodian,
      {
        requestId: second,
        scope: 'withheld_in_full',
        recordDescription: 'Email from the town attorney',
        exemptionKey: 'nh.rtk.91a5.xii',
        explanation: 'The email seeks legal advice from counsel.',
      },
      signal,
    )
    expect(
      await denyRequest(
        { db: handle.db, store, actor: custodian, signal, now: at('2026-11-02') },
        { requestId: second, deniedOn: d('2026-11-02') },
      ),
    ).toEqual({ ok: false, error: 'before_statement' })
    expect(
      await denyRequest(
        { db: handle.db, store, actor: custodian, signal, now: at('2026-11-10') },
        { requestId: second, deniedOn: d('2026-11-10') },
      ),
    ).toMatchObject({ ok: true })
    expect(await viewOn(second, '2026-11-10')).toMatchObject({
      status: 'responded',
      deniedOn: '2026-11-10',
      current: null,
    })
    const third = await logOn('2026-11-02')
    const row = await rtkRequestView(handle.db, custodian, third, d('2026-11-02'), signal)
    const rowVersion = row.ok ? row.value.rowVersion : 0
    expect(
      await closeRequest(
        handle.db,
        custodian,
        {
          requestId: third,
          to: 'withdrawn',
          expectedRowVersion: rowVersion,
          withdrawalNote: 'Found it',
        },
        signal,
        at('2026-11-03'),
      ),
    ).toEqual({ ok: true, value: undefined })
    expect(await viewOn(third, '2026-11-03')).toMatchObject({ status: 'withdrawn', current: null })
    expect(await release(third, '2026-11-03')).toEqual({ ok: false, error: 'not_open' })
    const audited = await handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, 'rtk_request'), eq(auditLog.entityId, third)))
    expect(audited.map((row) => row.action).sort()).toEqual([
      'rtk.request_logged',
      'rtk.request_withdrawn',
    ])
  })

  it('takes a follow-up after an acknowledgement', async () => {
    setActivePackForTest(ACKNOWLEDGING_PACK)
    const id = await logOn('2026-11-02')
    expect(await respond(id, '2026-11-03', { kind: 'acknowledged' })).toMatchObject({ ok: true })
    expect(await viewOn(id, '2026-11-03')).toMatchObject({
      status: 'responded',
      acknowledgedOn: '2026-11-03',
      current: null,
    })
    expect(await respond(id, '2026-11-04', statement('2026-11-25'))).toMatchObject({ ok: true })
    expect(await viewOn(id, '2026-11-04')).toMatchObject({
      status: 'awaiting_decision',
      firstResponseOn: '2026-11-03',
      followUpOn: '2026-11-04',
      current: { kind: 'running', dueOn: '2026-11-25' },
    })
    expect((await viewOn(id, '2026-11-04')).statedDue?.due).toBe('2026-11-25')
  })
})
