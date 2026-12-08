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
import type { ReleaseInput } from '@/features/rtk/releases'
import {
  letterText as letterTextIn,
  makeReleaseWorld,
  RELEASE_NOW,
  type ReleasableDoc,
  type ReleaseWorld,
  releasableIn,
  releaseIn,
  tokenFromMail as tokenIn,
} from '@/features/rtk/releaseWorld'
import { recordWithholding } from '@/features/rtk/withholdings'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { staffActor } from '@/test/parcels'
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
let requestId: string
let mail: ReturnType<typeof createMemoryTransport>

beforeEach(async () => {
  w = await makeReleaseWorld()
  ;({ handle, store, custodian, requestId, mail } = w)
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
const tokenFromMail = () => tokenIn(w)
const _letterText = (documentId: string) => letterTextIn(w, documentId)

describe('release links', () => {
  async function linked(): Promise<{ doc: ReleasableDoc; token: string; releaseId: string }> {
    const doc = await releasable()
    const r = await release([{ documentId: doc.documentId, approvalId: doc.approvalId }], {
      method: 'electronic_link',
      recipientEmail: 'jordan@example.test',
    })
    if (!r.ok) throw new Error(`release ${r.error}`)
    return { doc, token: tokenFromMail(), releaseId: r.value.releaseId }
  }

  it('an electronic link needs a recipient and emails the token with the request subject', async () => {
    const doc = await releasable()
    expect(
      await release([{ documentId: doc.documentId, approvalId: doc.approvalId }], {
        method: 'electronic_link',
      }),
    ).toEqual({ ok: false, error: 'recipient_required' })
    await release([{ documentId: doc.documentId, approvalId: doc.approvalId }], {
      method: 'electronic_link',
      recipientEmail: 'jordan@example.test',
    })
    expect(mail.sent.at(-1)?.subject).toBe('Records for request RK-2027-0001')
    expect(mail.sent.at(-1)?.to).toBe('jordan@example.test')
    expect(tokenFromMail().length).toBeGreaterThan(30)
    const [row] = await handle.db.select().from(rtkReleases)
    expect(row?.linkTokenHash).not.toContain(tokenFromMail())
    expect(row?.linkExpiresAt?.toISOString()).toBe('2027-08-13T15:00:00.000Z')
  })

  it('release link serves only its own versions', async () => {
    const { doc, token } = await linked()
    const opened = await openRelease(handle.db, token, NOW, signal)
    expect(opened.ok && opened.value.items.map((i) => i.versionId)).toEqual([doc.redactedId])
    const own = await openReleaseVersion(handle.db, token, doc.redactedId, NOW, signal)
    expect(own).toMatchObject({ ok: true, value: { contentType: 'application/pdf' } })
    await handle.db
      .update(documents)
      .set({ title: 'Letter from the owner' })
      .where(eq(documents.id, doc.documentId))
    const readable = 'Letter from the owner.pdf'
    const reopened = await openRelease(handle.db, token, NOW, signal)
    const ownAgain = await openReleaseVersion(handle.db, token, doc.redactedId, NOW, signal)
    expect(reopened.ok && reopened.value.items.map((i) => i.downloadName)).toEqual([readable])
    expect(ownAgain.ok && ownAgain.value.filename).toBe(readable)
    const original = await openReleaseVersion(handle.db, token, doc.originalId, NOW, signal)
    expect(original).toEqual({ ok: false, error: 'not_found' })
    const other = await releasable()
    expect(await openReleaseVersion(handle.db, token, other.redactedId, NOW, signal)).toEqual({
      ok: false,
      error: 'not_found',
    })
  })

  it('a link of one release does not open the versions of the next release', async () => {
    const first = await linked()
    const second = await releasable()
    await release([{ documentId: second.documentId, approvalId: second.approvalId }], {
      method: 'electronic_link',
      recipientEmail: 'jordan@example.test',
      releasedOn: d('2027-07-12'),
    })
    const secondToken = tokenFromMail()
    expect(
      await openReleaseVersion(handle.db, first.token, second.redactedId, NOW, signal),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(
      (await openReleaseVersion(handle.db, secondToken, second.redactedId, NOW, signal)).ok,
    ).toBe(true)
  })

  it('revoked version answers 410 on a release link', async () => {
    const { doc, token } = await linked()
    await revokeApproval(
      handle.db,
      custodian,
      { approvalId: doc.approvalId, reason: 'The redaction missed a name' },
      signal,
      store,
    )
    const res = await openReleaseVersion(handle.db, token, doc.redactedId, NOW, signal)
    expect(res).toEqual({
      ok: false,
      error: { withdrawnOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    })
    const [item] = await handle.db.select().from(rtkReleaseItems)
    expect(item?.withdrawnReason).toBe('revoked')
    const opened = await openRelease(handle.db, token, NOW, signal)
    expect(opened.ok && opened.value.items[0]?.withdrawnOn).not.toBeNull()
  })

  it('revoking any approval of a version withdraws it from release links made under another approval', async () => {
    const staff = await staffActor(handle.db, 'staff')
    const doc = await uploadRedactionFixture(handle.db, store, staff, 'letter.pdf')
    const redacted = await redactedVersionOf(handle.db, store, staff, doc, 'public', requestId)
    const forRelease = await approveRendition(
      handle.db,
      staff,
      {
        versionId: redacted,
        purpose: 'rtk_release',
        rtkRequestId: requestId,
        reviewStatement: STATEMENT,
      },
      signal,
      store,
    )
    const forPublic = await approveRendition(
      handle.db,
      staff,
      { versionId: redacted, purpose: 'public', reviewStatement: STATEMENT },
      signal,
      store,
    )
    if (!forRelease.ok || !forPublic.ok) throw new Error('approve')
    const r = await release(
      [{ documentId: doc.documentId, approvalId: forRelease.value.approvalId }],
      {
        method: 'electronic_link',
        recipientEmail: 'jordan@example.test',
      },
    )
    if (!r.ok) throw new Error(`release ${r.error}`)
    const token = tokenFromMail()
    expect((await openReleaseVersion(handle.db, token, redacted, NOW, signal)).ok).toBe(true)
    await revokeApproval(
      handle.db,
      staff,
      { approvalId: forPublic.value.approvalId, reason: 'The public copy leaked a name' },
      signal,
      store,
    )
    const res = await openReleaseVersion(handle.db, token, redacted, NOW, signal)
    expect(res).toEqual({
      ok: false,
      error: { withdrawnOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    })
  })

  it('superseding a public approval leaves earlier release links working', async () => {
    const staff = await staffActor(handle.db, 'staff')
    const doc = await uploadRedactionFixture(handle.db, store, staff, 'letter.pdf')
    const redacted = await redactedVersionOf(handle.db, store, staff, doc, 'public', requestId)
    const first = await approveRendition(
      handle.db,
      staff,
      { versionId: redacted, purpose: 'public', reviewStatement: STATEMENT },
      signal,
      store,
    )
    if (!first.ok) throw new Error('approve')
    const r = await release([{ documentId: doc.documentId, approvalId: first.value.approvalId }], {
      method: 'electronic_link',
      recipientEmail: 'jordan@example.test',
    })
    if (!r.ok) throw new Error(`release ${r.error}`)
    const token = tokenFromMail()
    const next = await redactedVersionOf(handle.db, store, staff, doc)
    await approveRendition(
      handle.db,
      staff,
      { versionId: next, purpose: 'public', reviewStatement: STATEMENT },
      signal,
      store,
    )
    expect((await openReleaseVersion(handle.db, token, redacted, NOW, signal)).ok).toBe(true)
  })

  it('a superseded approval can still be revoked and then withdraws the release made under it', async () => {
    const staff = await staffActor(handle.db, 'staff')
    const doc = await uploadRedactionFixture(handle.db, store, staff, 'letter.pdf')
    const redacted = await redactedVersionOf(handle.db, store, staff, doc, 'public', requestId)
    const first = await approveRendition(
      handle.db,
      staff,
      { versionId: redacted, purpose: 'public', reviewStatement: STATEMENT },
      signal,
      store,
    )
    if (!first.ok) throw new Error('approve')
    await release([{ documentId: doc.documentId, approvalId: first.value.approvalId }], {
      method: 'electronic_link',
      recipientEmail: 'jordan@example.test',
    })
    const token = tokenFromMail()
    const next = await redactedVersionOf(handle.db, store, staff, doc)
    await approveRendition(
      handle.db,
      staff,
      { versionId: next, purpose: 'public', reviewStatement: STATEMENT },
      signal,
      store,
    )
    const revoked = await revokeApproval(
      handle.db,
      staff,
      { approvalId: first.value.approvalId, reason: 'The old copy leaked a name' },
      signal,
      store,
    )
    expect(revoked.ok).toBe(true)
    const res = await openReleaseVersion(handle.db, token, redacted, NOW, signal)
    expect(res).toEqual({
      ok: false,
      error: { withdrawnOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    })
  })

  it('expired link answers expired and an unknown token is invalid', async () => {
    const { token } = await linked()
    const later = new Date('2027-08-14T15:00:00Z')
    expect(await openRelease(handle.db, token, later, signal)).toEqual({
      ok: false,
      error: 'expired',
    })
    expect(await openRelease(handle.db, 'not-a-token', NOW, signal)).toEqual({
      ok: false,
      error: 'invalid',
    })
    expect(
      await openReleaseVersion(
        handle.db,
        token,
        '00000000-0000-4000-8000-000000000000',
        later,
        signal,
      ),
    ).toEqual({ ok: false, error: 'expired' })
  })

  it('a release made on paper has no link', async () => {
    const doc = await releasable()
    await release([{ documentId: doc.documentId, approvalId: doc.approvalId }])
    const [row] = await handle.db.select().from(rtkReleases)
    expect(row?.linkTokenHash).toBeNull()
    expect(mail.sent).toHaveLength(0)
  })
})
