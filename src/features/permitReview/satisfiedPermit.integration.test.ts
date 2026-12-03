import { and, asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { documents } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordConditionsSatisfied } from '@/features/permitReview/satisfied'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { pdfText } from '@/test/pdfText'
import {
  issuedPermit,
  openClockId,
  REVIEW_NOW,
  setupReviewWorld,
} from '@/test/permitReviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld
let store: ObjectStore

beforeAll(() => {
  setActivePackForTest(XX_PERMIT_REVIEW)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupReviewWorld(handle)
  store = (await makeTestStore()).store
})
afterEach(async () => {
  await handle.drop()
})

async function permitDocuments(applicationId: string) {
  return await handle.db
    .select()
    .from(documents)
    .where(and(eq(documents.recordId, applicationId), eq(documents.docKind, 'issued_permit')))
    .orderBy(asc(documents.seq))
}

describe('the permit on file after a permanent satisfaction', () => {
  it('stores an annotated revision with the finding and facts, linked to the original', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    await handle.db.insert(documents).values({
      recordKind: 'application',
      recordId: id,
      title: 'Permit',
      docKind: 'issued_permit',
      createdByKind: 'system',
    })
    const recorded = await recordConditionsSatisfied(
      handle.db,
      world.staff,
      {
        applicationId: id,
        expectedClockId: await openClockId(id),
        requestedOn: d('2027-09-01'),
        determinedOn: d('2027-09-10'),
        facts: 'Paving and screening complete and inspected.',
      },
      signal,
      REVIEW_NOW,
      { store },
    )
    if (!recorded.ok) throw new Error(recorded.error)
    const [original, annotated] = await permitDocuments(id)
    expect(annotated?.id).toBe(recorded.value.permitDocumentId)
    expect(original?.supersededBy).toBe(annotated?.id)
    expect(annotated?.supersededBy).toBeNull()
    expect(annotated?.title).toContain('conditions permanently satisfied')
    const text = await pdfText(await downloadObject(handle.db, store, annotated?.id ?? ''))
    expect(text.replace(/\s+/g, ' ')).toContain('Paving and screening complete and inspected.')
  })
})
