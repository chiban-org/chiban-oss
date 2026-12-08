import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { documents, rtkWithholdings } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { documentVisibleTo } from '@/features/documents/visibility'
import { logRequest, rtkRequestView } from '@/features/rtk/requests'
import { recordFirstResponse as recordAt } from '@/features/rtk/responses'
import { recordWithholding } from '@/features/rtk/withholdings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { seedParcelWorld, staffActor } from '@/test/parcels'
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
let custodian: Actor
let reviewer: Actor
let applicant: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db, 'staff')
  custodian = await staffActor(handle.db, 'records_custodian')
  reviewer = await staffActor(handle.db, 'reviewer')
  applicant = await staffActor(handle.db, 'applicant')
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

describe('withholdings', () => {
  const base = (requestId: string) => ({
    requestId,
    scope: 'withheld_in_full' as const,
    recordDescription: 'Email from the town attorney about the Birch Lane variance',
    exemptionKey: 'nh.rtk.91a5.xii',
    explanation: 'The email is a confidential communication seeking legal advice from counsel.',
  })

  it('withholding citing 91-A:5 IV with a 12 character explanation is explanation_required', async () => {
    const requestId = await loggedId()
    const r = await recordWithholding(
      handle.db,
      staff,
      { ...base(requestId), exemptionKey: 'nh.rtk.91a5.iv', explanation: 'twelve chars' },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'explanation_required' })
  })

  it('other_law without a citation is citation_required', async () => {
    const requestId = await loggedId()
    const r = await recordWithholding(
      handle.db,
      staff,
      { ...base(requestId), exemptionKey: 'other_law' },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'citation_required' })
  })

  it('an unknown exemption key is unknown_exemption', async () => {
    const requestId = await loggedId()
    const r = await recordWithholding(
      handle.db,
      staff,
      { ...base(requestId), exemptionKey: 'nh.rtk.91a5.xiv' },
      signal,
    )
    expect(r).toEqual({ ok: false, error: 'unknown_exemption' })
  })

  it('a cited withholding is stored', async () => {
    const requestId = await loggedId()
    const r = await recordWithholding(handle.db, staff, base(requestId), signal)
    expect(r.ok).toBe(true)
    expect(await handle.db.select().from(rtkWithholdings)).toHaveLength(1)
  })
})

describe('who can see a request', () => {
  it('reviewer and applicant get 404 for a request', async () => {
    const requestId = await loggedId()
    expect((await rtkRequestView(handle.db, reviewer, requestId, d('2027-07-14'), signal)).ok).toBe(
      false,
    )
    expect(
      (await rtkRequestView(handle.db, applicant, requestId, d('2027-07-14'), signal)).ok,
    ).toBe(false)
    expect((await rtkRequestView(handle.db, staff, requestId, d('2027-07-14'), signal)).ok).toBe(
      true,
    )
  })

  it('the response letter document is visible to full roles only', async () => {
    const requestId = await loggedId()
    const r = await recordFirstResponse(
      handle.db,
      store,
      custodian,
      {
        requestId,
        kind: 'website_reference',
        websiteUrl: 'https://alderpond.example/permits',
        respondedOn: d('2027-07-09'),
      },
      signal,
    )
    if (!r.ok) throw new Error('response failed')
    const visibleTo = async (actor: Actor | null) =>
      (
        await handle.db
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.id, r.value.letterDocumentId), documentVisibleTo(actor)))
      ).length
    expect(await visibleTo(custodian)).toBe(1)
    expect(await visibleTo(reviewer)).toBe(0)
    expect(await visibleTo(applicant)).toBe(0)
    expect(await visibleTo(null)).toBe(0)
  })
})
