import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations, configVersions } from '@/db/schema'
import { responseDueOf } from '@/features/citations/citationCase'
import { issueCitation } from '@/features/citations/issue'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  issuedCitation,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let store: ObjectStore
let w: CitationWorld

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishBusinessDays(on: boolean, publishedAt: string) {
  await publishLocalOptions(handle.db, w.admin, {
    ...XX_CITATION_OPTIONS_ON,
    'xx.citation_business_days': on,
  })
  const [latest] = await handle.db
    .select({ id: configVersions.id })
    .from(configVersions)
    .where(and(eq(configVersions.kind, 'local_options'), eq(configVersions.status, 'published')))
    .orderBy(desc(configVersions.publishedAt))
    .limit(1)
  await handle.db
    .update(configVersions)
    .set({ publishedAt: new Date(publishedAt) })
    .where(eq(configVersions.id, latest?.id ?? ''))
}

async function dueOf(id: string): Promise<string | undefined> {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, id))
  return row === undefined ? undefined : (await responseDueOf(handle.db, row)).due
}

describe('the business-day option of a citation response', () => {
  it('is read as of the issue date when the citation is entered later', async () => {
    await publishBusinessDays(true, '2027-02-01T12:00:00Z')
    await publishBusinessDays(false, '2027-03-08T12:00:00Z')
    const { caseId, findingId } = await caseWithFinding(handle.db, w)
    const issued = await issueCitation(
      handle.db,
      store,
      w.staff,
      validInput(caseId, findingId, w.entryId),
      signal,
      new Date('2027-03-08T15:00:00Z'),
    )
    if (!issued.ok) throw new Error(issued.error)
    expect(await dueOf(issued.value.citationId)).toBe('2027-03-16')
  })

  it('is read as of the issue date, not the database entry time, when a closure re-dates it', async () => {
    const { citationId } = await issuedCitation(handle.db, store, w)
    expect(await dueOf(citationId)).toBe('2027-03-12')
    await publishBusinessDays(true, '2027-03-08T12:00:00Z')
    await handle.db
      .update(citations)
      .set({ createdAt: new Date('2027-03-09T12:00:00Z') })
      .where(eq(citations.id, citationId))
    const closed = await addOneOffClosure(
      handle.db,
      w.admin,
      { closedOn: '2027-03-12' as CivilDate, reason: 'Storm' },
      signal,
      new Date('2027-03-10T15:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await dueOf(citationId)).toBe('2027-03-15')
  })
})
