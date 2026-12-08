import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { documentVersions, files } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { approveRendition } from '@/features/renditions/approvals'
import { createRelease, type ReleaseInput } from '@/features/rtk/releases'
import { logRequest } from '@/features/rtk/requests'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { pdfText } from '@/test/pdfText'
import { uploadRedactionFixture } from '@/test/redactionFixtures'
import { redactedVersionOf, STATEMENT } from '@/test/renditionFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
export const RELEASE_NOW = new Date('2027-07-14T15:00:00Z')

export interface ReleaseWorld {
  handle: TestDb
  store: ObjectStore
  custodian: Actor
  reviewer: Actor
  requestId: string
  mail: ReturnType<typeof createMemoryTransport>
}

export async function makeReleaseWorld(): Promise<ReleaseWorld> {
  const handle = await makeTestDb()
  const store = (await makeTestStore()).store
  await seedParcelWorld(handle.db)
  const custodian = await staffActor(handle.db, 'records_custodian')
  const reviewer = await staffActor(handle.db, 'reviewer')
  const logged = await logRequest(
    handle.db,
    custodian,
    {
      receivedOn: '2027-07-02',
      receivedVia: 'email',
      requesterName: 'Jordan Reyes',
      requesterContact: 'jordan@example.test',
      description: 'The Birch Lane owner letters',
    },
    signal,
    RELEASE_NOW,
  )
  if (!logged.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'log')
  const mail = createMemoryTransport()
  return { handle, store, custodian, reviewer, requestId: logged.value.requestId, mail }
}

export interface ReleasableDoc {
  documentId: string
  originalId: string
  redactedId: string
  approvalId: string
}

export async function releasableIn(w: ReleaseWorld): Promise<ReleasableDoc> {
  const { handle, store, custodian, requestId } = w
  const doc = await uploadRedactionFixture(
    handle.db,
    store,
    custodian,
    'letter.pdf',
    undefined,
    false,
  )
  const redactedId = await redactedVersionOf(
    handle.db,
    store,
    custodian,
    doc,
    'rtk_release',
    requestId,
  )
  const approved = await approveRendition(
    handle.db,
    custodian,
    {
      versionId: redactedId,
      purpose: 'rtk_release',
      rtkRequestId: requestId,
      reviewStatement: STATEMENT,
    },
    signal,
    store,
  )
  if (!approved.ok) throw new AppError(ErrorIds.DB_INVARIANT, `approve ${approved.error}`)
  return {
    documentId: doc.documentId,
    originalId: doc.versionId,
    redactedId,
    approvalId: approved.value.approvalId,
  }
}

export function releaseIn(
  w: ReleaseWorld,
  items: { documentId: string; approvalId: string }[],
  extra: Partial<ReleaseInput> = {},
  actor: Actor = w.custodian,
) {
  return createRelease(
    w.handle.db,
    w.store,
    w.mail,
    actor,
    {
      requestId: w.requestId,
      releasedOn: '2027-07-09',
      method: 'paper',
      items,
      ...extra,
    },
    signal,
    RELEASE_NOW,
  )
}

export function tokenFromMail(w: ReleaseWorld): string {
  return /\/records\/releases\/([A-Za-z0-9_-]+)/.exec(w.mail.sent.at(-1)?.text ?? '')?.[1] ?? ''
}

export async function letterText(w: ReleaseWorld, documentId: string): Promise<string> {
  const [version] = await w.handle.db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
  const [file] = await w.handle.db
    .select()
    .from(files)
    .where(eq(files.sha256, version?.fileSha256 ?? ''))
  const stream = await w.store.getStream(file?.storageKey ?? '', signal)
  if (!stream.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'bytes')
  return (await pdfText(new Uint8Array(await new Response(stream.value).arrayBuffer()))).replace(
    /\n/g,
    ' ',
  )
}
