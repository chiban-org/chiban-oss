import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { citations } from '@/db/schema'
import { withResponseDue } from '@/features/citations/citationCase'
import { finalOrderDocumentInput } from '@/features/citations/citationPdf'
import { citationRuleAt } from '@/features/citations/citationRule'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { currentParty } from '@/features/parties/currentParty'
import { documentFrame } from '@/features/pdf/documentFrame'
import { CITATION_SOURCE } from '@/features/templates/preview/citationSources'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_SALE_PACK } from '@/test/packs/xx/vocabulary/linksParties'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: CitationWorld
let citation: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_SALE_PACK)
  world = await citationWorld(handle.db)
  const { store } = await makeTestStore()
  const issued = await issuedCitation(handle.db, store, world)
  citation = { kind: 'citation', id: issued.citationId }
})
afterEach(async () => {
  vi.useRealTimers()
  setActivePackForTest(null)
  await handle.drop()
})

function recordSale() {
  return submitPanelForm(
    handle.db,
    world.staff,
    citation,
    'record_sale',
    { acted_on: '2027-04-12', new_party_name: 'Sam Buyer', transferred_on: '2027-04-12' },
    at('2027-04-12'),
  )
}

const respondentOn = (day: string) =>
  currentParty(handle.db, citation, { role: 'respondent', on: day as CivilDate }, signal)

async function previewName(): Promise<string | null | undefined> {
  const input = await CITATION_SOURCE.input(
    { db: handle.db, actor: world.staff, signal },
    citation.id,
  )
  return input?.context.values['citation.violatorName']
}

describe('substitute_party', () => {
  it('names the new owner as respondent from the sale and keeps the old one before it', async () => {
    expect(await respondentOn('2027-04-12')).toBe('Robin Renter')
    expect(await recordSale()).toMatchObject({ ok: true })
    expect(await respondentOn('2027-04-11')).toBe('Robin Renter')
    expect(await respondentOn('2027-04-12')).toBe('Sam Buyer')
    expect(await respondentOn('2027-06-01')).toBe('Sam Buyer')
    const [stored] = await handle.db
      .select({ name: citations.violatorName })
      .from(citations)
      .where(eq(citations.id, citation.id))
    expect(stored?.name).toBe('Robin Renter')
  })

  it('addresses later notices to the new owner', async () => {
    expect(await recordSale()).toMatchObject({ ok: true })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at('2027-04-11'))
    expect(await previewName()).toBe('Robin Renter')
    vi.setSystemTime(at('2027-05-01'))
    expect(await previewName()).toBe('Sam Buyer')
    const [row] = await handle.db.select().from(citations).where(eq(citations.id, citation.id))
    if (row === undefined) return expect.fail('no citation')
    const order = finalOrderDocumentInput({
      citation: await withResponseDue(handle.db, row),
      order: {
        id: 'b2c4e6a8-0000-4000-8000-000000000001',
        caseTransitionId: null,
        citationId: row.id,
        hearingId: null,
        kind: 'hearing_upheld',
        enteredOn: '2027-05-01',
        findings: null,
        fineCents: null,
        remedyText: null,
        remedyDueOn: null,
        fineIfNotRemediedCents: null,
        remedyResult: null,
        remedyResultOn: null,
        appealWaived: false,
        appealDue: null,
        appealFiledOn: null,
        noticeSentOn: null,
        noticeMethod: null,
        documentId: null,
        supersededAt: null,
        supersededReason: null,
        enteredBy: null,
        createdAt: at('2027-05-01'),
      },
      rule: citationRuleAt(row.ruleKey, row.ruleVersion),
      boardName: 'Vellmora Code Board',
      frame: await documentFrame(handle.db, {}, signal),
      respondentName: (await respondentOn('2027-05-01')) ?? undefined,
    })
    expect(order.context.values['citation.violatorName']).toBe('Sam Buyer')
  })
})
