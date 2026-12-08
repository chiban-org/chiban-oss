import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases } from '@/db/schema'
import { recordCitationResponse } from '@/features/citations/responses'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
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

async function resolve(caseId: string) {
  const [row] = await handle.db
    .select()
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  return await moveEnforcementCase(
    handle.db,
    w.staff,
    { caseId, purpose: 'resolve', expectedRowVersion: row?.rowVersion ?? 0 },
    signal,
    LATER,
  )
}

describe('resolving a case with a citation', () => {
  it('refuses while a citation is open and allows it once paid', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    expect(await resolve(caseId)).toEqual(err('citation_open'))
    const paid = await recordCitationResponse(
      handle.db,
      w.staff,
      { citationId, kind: 'paid', receivedOn: '2027-03-09' as CivilDate },
      signal,
      LATER,
    )
    expect(paid.ok).toBe(true)
    expect((await resolve(caseId)).ok).toBe(true)
  })
})
