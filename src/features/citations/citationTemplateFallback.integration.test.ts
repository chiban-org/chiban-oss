import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations } from '@/db/schema'
import { issueCitation } from '@/features/citations/issue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { doc, fields, locked, section } from '@/features/templates/doc/build'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  FINDING_FACTS,
  validInput,
} from '@/test/citationFixtures'
import { insertPublishedDirect } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { pdfWording } from '@/test/pdfWording'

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

describe('a published citation template missing required contents', () => {
  it('is not used, so the issued citation still carries every required item', async () => {
    await insertPublishedDirect(handle.db, w.admin, {
      kind: 'template',
      key: 'citation-thin',
      version: 1,
      body: {
        key: 'citation-thin',
        label: 'Thin citation',
        kind: 'citation',
        format: 'doc',
        doc: doc(
          fields([
            ['To', 'citation.violatorName'],
            ['Officer', 'citation.officerName'],
          ]),
          section('citation.fines'),
          locked('citation.waiver'),
        ),
      },
    })
    const { caseId, findingId } = await caseWithFinding(handle.db, w)
    const issued = await issueCitation(
      handle.db,
      store,
      w.staff,
      validInput(caseId, findingId, w.entryId),
      signal,
      CITATION_NOW,
    )
    if (!issued.ok) throw new Error(issued.error)
    const [row] = await handle.db
      .select()
      .from(citations)
      .where(eq(citations.id, issued.value.citationId))
    const text = (
      await pdfWording(await downloadObject(handle.db, store, row?.documentId ?? ''))
    ).replace(/\s+/g, ' ')
    for (const line of [
      FINDING_FACTS,
      'Vellmora Zoning Code 7.2',
      'By March 12, 2027, pay the fine',
    ]) {
      expect(text).toContain(line)
    }
  })
})
