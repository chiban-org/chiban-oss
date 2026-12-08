import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type CitationRow, citations, type FinalOrderRow } from '@/db/schema'
import { finalOrderDocumentFor } from '@/features/citations/finalOrders'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { currentParty } from '@/features/parties/currentParty'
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

function recordSale(address = '') {
  return submitPanelForm(
    handle.db,
    world.staff,
    citation,
    'record_sale',
    {
      acted_on: '2027-04-12',
      new_party_name: 'Sam Buyer',
      new_party_address: address,
      transferred_on: '2027-04-12',
    },
    at('2027-04-12'),
  )
}

function finalOrderOn(row: CitationRow, enteredOn: string): FinalOrderRow {
  return {
    id: 'b2c4e6a8-0000-4000-8000-000000000001',
    caseTransitionId: null,
    citationId: row.id,
    hearingId: null,
    kind: 'hearing_upheld',
    enteredOn,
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
    createdAt: at(enteredOn),
  }
}

async function finalOrderAddressee(enteredOn: string): Promise<string[]> {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, citation.id))
  if (row === undefined) return expect.fail('no citation')
  const input = await finalOrderDocumentFor(
    handle.db,
    { citation: row, order: finalOrderOn(row, enteredOn) },
    signal,
  )
  const values = input.context.values
  return [values['citation.violatorName'] ?? '', values['citation.violatorAddress'] ?? '']
}

const respondentOn = (day: string) =>
  currentParty(handle.db, citation, { role: 'respondent', on: day as CivilDate }, signal)

async function previewAddressee(): Promise<string[]> {
  const input = await CITATION_SOURCE.input(
    { db: handle.db, actor: world.staff, signal },
    citation.id,
  )
  const values = input?.context.values ?? {}
  return [values['citation.violatorName'] ?? '', values['citation.violatorAddress'] ?? '']
}

describe('substitute_party', () => {
  it('offers the case documents as the deed of a sale', async () => {
    const panel = await loadCasePanel(handle.db, citation, world.staff, signal, at('2027-04-12'))
    const field = panel?.moves
      .find((m) => m.transitionKey === 'record_sale')
      ?.fields.find((f) => f.key === 'document_id')
    expect(field).toMatchObject({ type: 'select', required: false })
  })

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

  it('addresses later notices to the new owner at the address the sale gives', async () => {
    expect(await recordSale('9 Elm Street, Vellmora')).toMatchObject({ ok: true })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at('2027-04-11'))
    expect(await previewAddressee()).toEqual(['Robin Renter', '14 Birch Lane, Vellmora'])
    vi.setSystemTime(at('2027-05-01'))
    expect(await previewAddressee()).toEqual(['Sam Buyer', '9 Elm Street, Vellmora'])
    vi.useRealTimers()
    expect(await finalOrderAddressee('2027-04-11')).toEqual([
      'Robin Renter',
      '14 Birch Lane, Vellmora',
    ])
    expect(await finalOrderAddressee('2027-05-01')).toEqual(['Sam Buyer', '9 Elm Street, Vellmora'])
  })

  it('keeps the stored address when the sale gives none', async () => {
    expect(await recordSale()).toMatchObject({ ok: true })
    expect(await finalOrderAddressee('2027-05-01')).toEqual([
      'Sam Buyer',
      '14 Birch Lane, Vellmora',
    ])
  })
})
