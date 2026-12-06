import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { missingDocumentsFor } from '@/features/contractors/dashboardDocuments'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { missingDocumentsByApplication } from '@/features/portal/homeDocuments'
import type { ObjectStore } from '@/features/storage/objectStore'
import { applicationMover } from '@/test/applicationMoveWorld'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { DECISION_STUDY } from '@/test/documentItemFixtures'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_APP_LIFECYCLES } from '@/test/packs/xx/appLifecycles'
import { XX_HOOK_PACK, XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const NOW = new Date('2027-05-03T16:00:00Z')

const APP_CLASSIFICATIONS = new Map(
  XX_APP_LIFECYCLES.manifest.classifications.map((c) => [c.key, c]),
)

const PACK = xxPackWith({
  manifest: {
    ...XX_HOOK_PACK.manifest,
    classifications: XX_HOOK_PACK.manifest.classifications.map(
      (c) => APP_CLASSIFICATIONS.get(c.key) ?? c,
    ),
    lifecycles: [
      ...(XX_HOOK_PACK.manifest.lifecycles ?? []),
      ...(XX_APP_LIFECYCLES.manifest.lifecycles ?? []),
    ],
    switches: [
      ...(XX_HOOK_PACK.manifest.switches ?? []),
      ...(XX_APP_LIFECYCLES.manifest.switches ?? []),
    ],
  },
})

let handle: TestDb
let world: LifecycleWorld
let store: ObjectStore
let caseRef: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  world = await setupHookWorld(handle.db, PACK)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_HOOK_TYPE_KEY, {
    ...XX_HOOK_TYPE,
    documents: [DECISION_STUDY],
  })
  caseRef = await openHookCase(handle.db, world, '2027-05-03')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function contractorMissing(id: string) {
  const rows = await handle.db.select().from(applications).where(eq(applications.id, id))
  return (await missingDocumentsFor(handle.db, rows, signal)).get(id)
}

describe('documents on a runner case', () => {
  it('lists the missing decision document on the portal home of a runner case', async () =>
    expect(
      (await missingDocumentsByApplication(handle.db, [caseRef.id], signal)).get(caseRef.id),
    ).toEqual(['Drainage study']))

  it('lists it on the contractor dashboard', async () =>
    expect(await contractorMissing(caseRef.id)).toEqual(['Drainage study']))

  it('lets the applicant upload it', async () => {
    const uploaded = await uploadAs(
      handle.db,
      store,
      world.applicant,
      { kind: 'application', id: caseRef.id },
      pdfBytes('study'),
      {
        itemKey: 'drainage_study',
      },
    )
    expect(uploaded.documentId).toEqual(expect.any(String))
  })

  it('names the missing document as a hint on the decision move', async () => {
    const blocked = await blockedMoves(handle.db, caseRef, world.staff, signal, NOW)
    expect(blocked.find((b) => b.transitionKey === 'grant')?.reasons).toEqual([
      'Documents not provided: Drainage study.',
    ])
  })

  it('names it in the refusal when staff submit the decision form', async () =>
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        caseRef,
        'grant',
        { acted_on: '2027-05-03' },
        NOW,
      ),
    ).toEqual({ ok: false, error: 'Documents not provided: Drainage study.' }))

  it('leaves a refusal of the case free of it', async () =>
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        caseRef,
        'refuse',
        { acted_on: '2027-05-03' },
        NOW,
      ),
    ).toMatchObject({ ok: true }))

  it('names a blocking condition in the refusal of an issue', async () => {
    const mover = applicationMover(handle.db, { ...world, reviewPanelId: world.reviewPanelId })
    const permit = await mover.made('decided')
    await mover.addCondition(permit, world.staff.userId, 'Fence the pool.')
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        { kind: 'application', id: permit },
        'issue',
        { acted_on: '2027-05-03' },
        NOW,
      ),
    ).toEqual({ ok: false, error: 'Unmet conditions block issuance: Fence the pool.' })
  })
})
