import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import {
  complaints,
  documents,
  documentVersions,
  enforcementCases,
  heldComplaints,
} from '@/db/schema'
import { submitComplaint } from '@/features/enforcement/complaints'
import { openCaseFromHeldComplaint } from '@/features/enforcement/heldComplaints'
import { releaseFileIfUnreferenced } from '@/features/files/releaseFile'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { at } from '@/test/applicationMoveWorld'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITY, XX_ETJ } from '@/test/packs/xx/areas'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
const photo = new Uint8Array(
  readFileSync(
    fileURLToPath(new URL('../../test/fixtures/anonymous/gps-artist.jpg', import.meta.url)),
  ),
)
let handle: TestDb
let world: AreaWorld
let store: ObjectStore

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAreaWorld(handle.db)
  store = (await makeTestStore()).store
  await assignArea(XX_ETJ, '2027-01-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function assignArea(areaKind: string, validFrom: string): Promise<void> {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  expect(
    await postAction(
      handle.db,
      world.admin,
      assignAreaAction,
      { parcelId: world.etjParcel, areaKind, validFrom },
      at(validFrom),
    ),
  ).toMatchObject({ ok: true })
}

async function publicComplaint(on: string) {
  const recorded = await submitComplaint(
    handle.db,
    null,
    {
      channel: 'public_named',
      locationText: '9 Ridge Rd',
      description: 'A shed went up on the ridge',
      parcelId: world.etjParcel,
      name: 'Dana Whitlock',
    },
    {
      signal,
      now: at(on),
      attachments: { store, photos: [{ bytes: photo, type: 'image/jpeg' }] },
    },
  )
  if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, recorded.error)
  return recorded.value
}

async function heldRows() {
  return await handle.db.select().from(heldComplaints)
}

describe('a complaint on a parcel in an area that takes no enforcement cases', () => {
  it('is held as a staff-only record with its photo and opens no case', async () => {
    const recorded = await publicComplaint('2027-03-01')
    expect(recorded.caseId).toBeNull()
    expect(await heldRows()).toEqual([
      expect.objectContaining({
        number: recorded.number,
        locationText: '9 Ridge Rd',
        description: 'A shed went up on the ridge',
        parcelId: world.etjParcel,
        areaKey: XX_ETJ,
        photoSha256s: [expect.any(String)],
        caseId: null,
      }),
    ])
    expect(await handle.db.select().from(enforcementCases)).toEqual([])
    expect(await handle.db.select().from(complaints)).toEqual([])
    expect(await handle.db.select().from(documents)).toEqual([])
  })

  it('keeps its photo when a disposition releases files', async () => {
    await publicComplaint('2027-03-01')
    const [held] = await heldRows()
    expect(
      await releaseFileIfUnreferenced(
        handle.db,
        held?.photoSha256s[0] ?? '',
        '00000000-0000-4000-8000-000000000001',
        signal,
      ),
    ).toBe('still_referenced')
  })

  it('refuses to open a case from it while the bar applies', async () => {
    await publicComplaint('2027-03-01')
    const [held] = await heldRows()
    expect(
      await openCaseFromHeldComplaint(
        handle.db,
        world.staff,
        { heldComplaintId: held?.id ?? '', now: at('2027-03-05') },
        signal,
      ),
    ).toEqual({ ok: false, error: 'not_allowed_in_area' })
  })

  it('opens a case once the bar no longer applies, carrying the photo to it', async () => {
    await publicComplaint('2027-03-01')
    const [held] = await heldRows()
    await assignArea(XX_CITY, '2027-04-01')
    const opened = await openCaseFromHeldComplaint(
      handle.db,
      world.staff,
      { heldComplaintId: held?.id ?? '', now: at('2027-04-02') },
      signal,
    )
    if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, opened.error)
    const photos = await handle.db
      .select({ sha256: documentVersions.fileSha256 })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
      .where(
        and(
          eq(documents.recordKind, 'enforcement_case'),
          eq(documents.recordId, opened.value.caseId),
          eq(documents.docKind, 'enforcement_photo'),
        ),
      )
    expect(photos.map((p) => p.sha256)).toEqual(held?.photoSha256s)
    expect(await handle.db.select().from(complaints)).toEqual([
      expect.objectContaining({ number: held?.number, caseId: opened.value.caseId }),
    ])
    expect(await heldRows()).toEqual([
      expect.objectContaining({ caseId: opened.value.caseId, openedOn: '2027-04-02' }),
    ])
  })
})
