import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  documents,
  documentVersions,
  files,
  rtkReleaseItems,
  rtkReleases,
  rtkRequests,
  rtkWithholdings,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { createMemoryTransport } from '@/features/mail/memoryTransport'
import { approveRendition, revokeApproval } from '@/features/renditions/approvals'
import { openRelease, openReleaseVersion } from '@/features/rtk/releaseLinks'
import { createRelease, type ReleaseInput } from '@/features/rtk/releases'
import {
  letterText as letterTextIn,
  makeReleaseWorld,
  RELEASE_NOW,
  type ReleaseWorld,
  releasableIn,
  releaseIn,
  tokenFromMail as tokenIn,
} from '@/features/rtk/releaseWorld'
import { requestDues } from '@/features/rtk/requestDues'
import { closeRequest, logRequest } from '@/features/rtk/requests'
import { recordWithholding } from '@/features/rtk/withholdings'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { uploadRedactionFixture } from '@/test/redactionFixtures'
import { redactedVersionOf, STATEMENT } from '@/test/renditionFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = RELEASE_NOW
let w: ReleaseWorld
let handle: TestDb
let store: ObjectStore
let custodian: Actor
let reviewer: Actor
let requestId: string
let mail: ReturnType<typeof createMemoryTransport>

beforeEach(async () => {
  w = await makeReleaseWorld()
  ;({ handle, store, custodian, reviewer, requestId, mail } = w)
})
afterEach(async () => {
  await handle.drop()
})

const releasable = () => releasableIn(w)
const release = (
  items: { documentId: string; approvalId: string }[],
  extra: Partial<ReleaseInput> = {},
  actor: Actor = custodian,
) => releaseIn(w, items, extra, actor)
const _tokenFromMail = () => tokenIn(w)
const letterText = (documentId: string) => letterTextIn(w, documentId)

describe('creating a release', () => {
  it('release with an unapproved redacted version is approval_missing', async () => {
    const doc = await releasable()
    const other = await uploadRedactionFixture(
      handle.db,
      store,
      custodian,
      'letter.pdf',
      undefined,
      false,
    )
    const loose = await redactedVersionOf(
      handle.db,
      store,
      custodian,
      other,
      'rtk_release',
      requestId,
    )
    expect(loose).not.toBe('')
    expect(await release([{ documentId: other.documentId, approvalId: doc.approvalId }])).toEqual({
      ok: false,
      error: 'approval_missing',
    })
    expect(
      await release([
        { documentId: other.documentId, approvalId: '00000000-0000-4000-8000-000000000000' },
      ]),
    ).toEqual({ ok: false, error: 'approval_missing' })
    expect(await handle.db.select().from(rtkReleases)).toHaveLength(0)
  })

  it('an approval that was revoked is approval_revoked', async () => {
    const doc = await releasable()
    await revokeApproval(
      handle.db,
      custodian,
      { approvalId: doc.approvalId, reason: 'The redaction missed a name' },
      signal,
      store,
    )
    expect(await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])).toEqual({
      ok: false,
      error: 'approval_revoked',
    })
  })

  it('an rtk_release approval made for another request is approval_missing', async () => {
    const doc = await releasable()
    const second = await logRequest(
      handle.db,
      custodian,
      { receivedOn: d('2027-07-05'), receivedVia: 'mail', description: 'Another request' },
      signal,
      NOW,
    )
    if (!second.ok) throw new Error('log')
    const r = await createRelease(
      handle.db,
      store,
      mail,
      custodian,
      {
        requestId: second.value.requestId,
        releasedOn: d('2027-07-09'),
        method: 'paper',
        items: [{ documentId: doc.documentId, approvalId: doc.approvalId }],
      },
      signal,
      NOW,
    )
    expect(r).toEqual({ ok: false, error: 'approval_missing' })
  })

  it('releasing a redacted version records its exemptions as withholdings', async () => {
    const doc = await releasable()
    const r = await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ sequence: 1 }) })
    const rows = await handle.db.select().from(rtkWithholdings)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      requestId,
      scope: 'redacted',
      exemptionKey: 'nh.rtk.91a5.iv',
      documentId: doc.documentId,
    })
    expect(rows[0]?.releaseId).toBe(r.ok ? r.value.releaseId : '')
    expect(rows[0]?.explanation).toContain('private phone number')
  })

  it('releasing the original adds no withholding', async () => {
    const doc = await uploadRedactionFixture(
      handle.db,
      store,
      custodian,
      'letter.pdf',
      undefined,
      false,
    )
    const approved = await approveRendition(
      handle.db,
      custodian,
      {
        versionId: doc.versionId,
        purpose: 'rtk_release',
        rtkRequestId: requestId,
        reviewStatement: STATEMENT,
      },
      signal,
      store,
    )
    if (!approved.ok) throw new Error('approve')
    expect(
      (await release([{ documentId: doc.documentId, approvalId: approved.value.approvalId }])).ok,
    ).toBe(true)
    expect(await handle.db.select().from(rtkWithholdings)).toHaveLength(0)
  })

  it('the first release closes the response clock and a request that is closed refuses', async () => {
    const doc = await releasable()
    await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])
    const [row] = await handle.db.select().from(rtkRequests)
    expect(row?.status).toBe('responded')
    expect(row?.firstResponseKind).toBe('made_available')
    expect(row?.firstResponseOn).toBe('2027-07-09')
    expect((await requestDues(handle.db, requestId)).runningDue).toBeNull()
    const closed = await closeRequest(
      handle.db,
      custodian,
      { requestId, to: 'closed', expectedRowVersion: row?.rowVersion ?? 0 },
      signal,
      NOW,
    )
    expect(closed.ok).toBe(true)
    expect(await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])).toEqual({
      ok: false,
      error: 'not_open',
    })
  })

  it('second release is sequence 2 and leaves sequence 1 items unchanged', async () => {
    const first = await releasable()
    const second = await releasable()
    const r1 = await release([{ documentId: first.documentId, approvalId: first.approvalId }])
    const before = await handle.db.select().from(rtkReleaseItems)
    const r2 = await release([{ documentId: second.documentId, approvalId: second.approvalId }], {
      releasedOn: d('2027-07-12'),
    })
    expect(r1.ok && r1.value.sequence).toBe(1)
    expect(r2.ok && r2.value.sequence).toBe(2)
    const after = await handle.db.select().from(rtkReleaseItems)
    expect(after.filter((i) => i.releaseId === (r1.ok ? r1.value.releaseId : ''))).toEqual(before)
    expect(after).toHaveLength(2)
    const [request] = await handle.db.select().from(rtkRequests)
    expect(request?.firstResponseOn).toBe('2027-07-09')
  })

  it('letter lists every withholding from both releases', async () => {
    const first = await releasable()
    const second = await releasable()
    await recordWithholding(
      handle.db,
      custodian,
      {
        requestId,
        scope: 'withheld_in_full',
        recordDescription: 'Email from the town attorney',
        exemptionKey: 'nh.rtk.91a5.xii',
        explanation: 'The email is a confidential communication seeking legal advice.',
      },
      signal,
    )
    await release([{ documentId: first.documentId, approvalId: first.approvalId }])
    const r2 = await release([{ documentId: second.documentId, approvalId: second.approvalId }], {
      releasedOn: d('2027-07-12'),
    })
    if (!r2.ok) throw new Error('release 2')
    const [row] = await handle.db
      .select()
      .from(rtkReleases)
      .where(eq(rtkReleases.id, r2.value.releaseId))
    const text = await letterText(row?.letterDocumentId ?? '')
    expect(text).toContain('Email from the town attorney')
    expect(text).toContain('Attorney-client privileged communications and attorney work product')
    expect(text.split('RSA 91-A:5 IV').length - 1).toBeGreaterThanOrEqual(2)
    expect(text).toContain('Records released')
  })

  it('a release dated in the future or before the request was received is refused', async () => {
    const doc = await releasable()
    const items = [{ documentId: doc.documentId, approvalId: doc.approvalId }]
    expect(await release(items, { releasedOn: d('2027-07-20') })).toEqual({
      ok: false,
      error: 'future_date',
    })
    expect(await release(items, { releasedOn: d('2027-07-01') })).toEqual({
      ok: false,
      error: 'before_received',
    })
    expect(await handle.db.select().from(rtkReleases)).toHaveLength(0)
  })

  it('a reviewer cannot release', async () => {
    const doc = await releasable()
    expect(
      await release([{ documentId: doc.documentId, approvalId: doc.approvalId }], {}, reviewer),
    ).toEqual({
      ok: false,
      error: 'forbidden',
    })
  })

  it('release row update raises', async () => {
    const doc = await releasable()
    await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])
    await expectDbError(
      handle.db.update(rtkReleases).set({ releasedOn: '2027-01-01' }),
      /insert-only/,
    )
    await expectDbError(handle.db.delete(rtkReleases), /insert-only/)
  })
})
