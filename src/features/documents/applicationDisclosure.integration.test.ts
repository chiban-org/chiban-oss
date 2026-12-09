import { afterEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { documents, documentVersions, files, renditionApprovals } from '@/db/schema'
import { resolveRendition } from '@/features/documents/visibility'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { XX_HOOK_OPENED, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'

const signal = new AbortController().signal

const WITHHELD_UNTIL_OPENED: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    disclosure: [
      {
        caseKind: 'application',
        disclosable: { fact: 'event', event: XX_HOOK_OPENED, occurred: true },
        citation: XX_RECORDS_ACT_3,
      },
    ],
  },
}

let handle: TestDb
let world: LifecycleWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function start(pack: StatePack) {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, pack)
  return hookSteps(handle.db, world)
}

async function approvedPublicDocument(ref: CaseRef): Promise<string> {
  const sha256 = ref.id.replaceAll('-', '').padEnd(64, '0')
  await handle.db.insert(files).values({
    sha256,
    sizeBytes: 10,
    contentType: 'application/pdf',
    storageKey: `fixtures/${sha256}`,
  })
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: ref.id,
      title: 'Site plan',
      docKind: 'attachment',
      isPublic: true,
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  if (doc === undefined)
    throw new AppError(ErrorIds.DB_INVARIANT, 'document insert returned no row')
  const [version] = await handle.db
    .insert(documentVersions)
    .values({
      documentId: doc.id,
      role: 'original',
      fileSha256: sha256,
      filename: 'site-plan.pdf',
      contentType: 'application/pdf',
    })
    .returning({ id: documentVersions.id })
  if (version === undefined)
    throw new AppError(ErrorIds.DB_INVARIANT, 'version insert returned no row')
  await handle.db.insert(renditionApprovals).values({
    documentId: doc.id,
    versionId: version.id,
    purpose: 'public',
    approvedByKind: 'system',
    reviewStatement: 'Fixture approval after staff review.',
  })
  return doc.id
}

async function anonymousGets(documentId: string): Promise<boolean> {
  return (await resolveRendition(handle.db, null, documentId, signal)).ok
}

describe('an approved public rendition of an application document', () => {
  it('stays hidden from the public while the application disclosure rule withholds it', async () => {
    const steps = await start(WITHHELD_UNTIL_OPENED)
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    const documentId = await approvedPublicDocument(ref)
    expect(await anonymousGets(documentId)).toBe(false)
    await steps.moveOn(ref, 'open_case', '2027-04-02')
    expect(await anonymousGets(documentId)).toBe(true)
  })

  it('is public when the pack declares no application disclosure rule', async () => {
    await start(XX_HOOK_PACK)
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    expect(await anonymousGets(await approvedPublicDocument(ref))).toBe(true)
  })
})
