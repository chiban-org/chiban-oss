import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { documents, documentVersions, files, rtkRequests } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { requestDues } from '@/features/rtk/requestDues'
import { logRequest, rtkRequestView } from '@/features/rtk/requests'
import { recordFirstResponse as recordAt } from '@/features/rtk/responses'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { pdfText } from '@/test/pdfText'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-07-14T15:00:00Z')
let handle: TestDb

const recordFirstResponse = (
  db: Parameters<typeof recordAt>[0],
  st: ObjectStore,
  actor: Actor,
  input: Parameters<typeof recordAt>[3],
  sig: AbortSignal,
) => recordAt(db, st, actor, input, sig, NOW)
let store: ObjectStore
let staff: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db, 'staff')
})
afterEach(async () => {
  await handle.drop()
})

async function log(receivedOn = '2027-07-02', actor: Actor = staff) {
  return await logRequest(
    handle.db,
    actor,
    {
      receivedOn: d(receivedOn),
      receivedVia: 'email',
      requesterName: 'Jordan Reyes',
      requesterContact: 'jordan@example.test',
      description: 'All permits issued on Birch Lane since 2024',
    },
    signal,
    NOW,
  )
}

async function loggedId(receivedOn = '2027-07-02'): Promise<string> {
  const r = await log(receivedOn)
  if (!r.ok) throw new Error(`log failed ${r.error}`)
  return r.value.requestId
}

async function letterText(documentId: string): Promise<string> {
  const [version] = await handle.db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
  const [file] = await handle.db
    .select()
    .from(files)
    .where(eq(files.sha256, version?.fileSha256 ?? ''))
  const stream = await store.getStream(file?.storageKey ?? '', signal)
  if (!stream.ok) throw new Error('bytes')
  const text = await pdfText(new Uint8Array(await new Response(stream.value).arrayBuffer()))
  return text.replace(/\n/g, ' ')
}

describe('logging a request', () => {
  it('request received 2027-07-02 stores due 2027-07-12 with the RSA 91-A:4 IV(b) counting method', async () => {
    const r = await log()
    expect(r.ok && r.value.due).toBe('2027-07-12')
    expect(r.ok && r.value.number).toBe('RK-2027-0001')
    const [row] = await handle.db.select().from(rtkRequests)
    const { responseDue } = await requestDues(handle.db, row?.id ?? '')
    expect(responseDue.due).toBe('2027-07-12')
    expect(responseDue.ruleKey).toBe('nh.rtk.response')
    expect(responseDue.countingMethod).toContain('5 business days after 2027-07-02')
    expect(row?.status).toBe('open')
  })

  it('a received date in the future is future_date', async () => {
    const r = await log('2027-07-20')
    expect(r).toEqual({ ok: false, error: 'future_date' })
  })
})

describe('first responses', () => {
  it('denial without a withholding is withholding_required', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      { requestId, kind: 'denied', respondedOn: d('2027-07-09') },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'withholding_required' })
  })

  it('time statement sets stated_due and awaiting_decision', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'time_statement',
        respondedOn: d('2027-07-09'),
        timeStatement: {
          statedDate: d('2027-07-30'),
          delayReason: 'The records are in off-site storage and must be retrieved and reviewed.',
          costEstimate: [{ label: 'Copies, 120 pages', cents: 1200 }],
        },
      },
      signal,
    )
    expect(r.ok).toBe(true)
    const [row] = await handle.db.select().from(rtkRequests)
    expect(row?.status).toBe('awaiting_decision')
    const dues = await requestDues(handle.db, row?.id ?? '')
    expect(dues.statedDue?.due).toBe('2027-07-30')
    expect(dues.statedDue?.ruleKey).toBe('nh.rtk.stated_time')
    expect(dues.runningDue).toBe('2027-07-30')
    if (r.ok) {
      const text = await letterText(r.value.letterDocumentId)
      expect(text).toContain('July 30, 2027')
      expect(text).toContain('off-site storage')
      expect(text).toContain('Copies, 120 pages')
    }
  })

  it('a time statement with a stated date before the response date is stated_date_required', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'time_statement',
        respondedOn: d('2027-07-09'),
        timeStatement: {
          statedDate: d('2027-07-01'),
          delayReason: 'The records are in off-site storage.',
          costEstimate: [],
        },
      },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'stated_date_required' })
  })

  it('a website reference without a url is website_url_required', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      { requestId, kind: 'website_reference', respondedOn: d('2027-07-09') },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'website_url_required' })
  })

  it('records made available with nothing released is release_required and the clock keeps running', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      { requestId, kind: 'made_available', respondedOn: d('2027-07-09') },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'release_required' })
    const [row] = await handle.db.select().from(rtkRequests)
    expect(row).toMatchObject({ status: 'open', firstResponseKind: null, firstResponseOn: null })
    const letters = await handle.db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.recordId, requestId))
    expect(letters).toHaveLength(0)
  })

  it('a website reference closes the response clock', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'website_reference',
        websiteUrl: 'https://alderpond.example/permits',
        respondedOn: d('2027-07-09'),
      },
      signal,
    )
    expect(r.ok).toBe(true)
    const [row] = await handle.db.select().from(rtkRequests)
    expect(row?.status).toBe('responded')
    expect((await requestDues(handle.db, row?.id ?? '')).runningDue).toBeNull()
    expect(row?.firstResponseKind).toBe('website_reference')
    const again = await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'website_reference',
        websiteUrl: 'https://alderpond.example/permits',
        respondedOn: d('2027-07-10'),
      },
      signal,
    )
    expect(again).toEqual({ ok: false, error: 'already_responded' })
  })

  it('response on 2027-07-13 shows responded late', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'website_reference',
        websiteUrl: 'https://alderpond.example/permits',
        respondedOn: d('2027-07-13'),
      },
      signal,
    )
    expect(r.ok).toBe(true)
    const view = await rtkRequestView(handle.db, staff, requestId, d('2027-07-14'), signal)
    expect(view.ok && view.value.timeliness).toEqual({
      kind: 'responded_late',
      dueOn: '2027-07-12',
      respondedOn: '2027-07-13',
    })
  })

  it('a response on the due date shows responded on time', async () => {
    const requestId = await loggedId()
    await recordFirstResponse(
      handle.db,
      store,
      staff,
      {
        requestId,
        kind: 'website_reference',
        websiteUrl: 'https://alderpond.example/permits',
        respondedOn: d('2027-07-12'),
      },
      signal,
    )
    const view = await rtkRequestView(handle.db, staff, requestId, d('2027-07-14'), signal)
    expect(view.ok && view.value.timeliness.kind).toBe('responded_on_time')
  })
})
