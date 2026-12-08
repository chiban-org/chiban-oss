import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citations, enforcementCases } from '@/db/schema'
import { responseDueOf } from '@/features/citations/citationCase'
import { type IssueCitationInput, issueCitation } from '@/features/citations/issue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { findIsoDates } from '@/test/leaks'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_OPTIONS_ON, XX_WITH_CODE_BOARD } from '@/test/packs/xx/citation'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let caseId = ''
let findingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ caseId, findingId } = await caseWithFinding(handle.db, w))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issue(patch: Partial<IssueCitationInput> = {}) {
  return await issueCitation(
    handle.db,
    store,
    w.staff,
    { ...validInput(caseId, findingId, w.entryId), ...patch },
    signal,
    CITATION_NOW,
  )
}

async function citationRow(id: string) {
  const [row] = await handle.db.select().from(citations).where(eq(citations.id, id))
  if (row === undefined) throw new Error('no citation')
  return row
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

describe('issuing a citation', () => {
  it('issues a citation, freezes the entry and counts seven calendar days', async () => {
    const row = await citationRow(must(await issue()).citationId)
    expect(row).toMatchObject({
      status: 'issued',
      number: 'CT-2027-0001',
      ordinanceSection: 'Vellmora Zoning Code 7.2',
      fineLabel: 'Parking in a front yard',
      uncontestedFineCents: 5000,
      contestedMaxCents: 25000,
      fineCents: null,
      issuedAtMinute: 840,
      serviceMethod: 'personal',
      deliveredToOfficialName: 'Dana Clerk',
      officerName: 'Ira Inspector',
    })
    expect(await responseDueOf(handle.db, row)).toMatchObject({
      ruleKey: 'xx.enf.citation_response',
      startEvent: 'citation_issued',
      startDate: '2027-03-05',
      due: '2027-03-12',
    })
    const [kase] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(kase?.status).toBe('violation_found')
  })

  it('counts business days when the town turned that on', async () => {
    await publishLocalOptions(handle.db, w.admin, {
      ...XX_CITATION_OPTIONS_ON,
      'xx.citation_business_days': true,
    })
    const row = await citationRow(must(await issue()).citationId)
    expect((await responseDueOf(handle.db, row)).due).toBe('2027-03-16')
  })

  it.each([
    [{ method: 'adult_on_premises', violatorAbsent: false }, 'service_facts_missing'],
    [{ method: 'posting', attempts: '  ' }, 'service_facts_missing'],
  ])('refuses %o', async (service, error) => {
    expect(await issue({ service: service as IssueCitationInput['service'] })).toEqual(err(error))
  })

  it('records the absence of the violator and the posting attempts', async () => {
    const posted = must(
      await issue({ service: { method: 'posting', attempts: 'Knocked on March 1 and 3.' } }),
    )
    expect(await citationRow(posted.citationId)).toMatchObject({
      serviceMethod: 'posting',
      postingAttempts: 'Knocked on March 1 and 3.',
    })
  })

  it('refuses delivery to the official before issue', async () => {
    expect(
      await issue({ deliveredToOfficial: { name: 'Dana Clerk', on: d('2027-03-04') } }),
    ).toEqual(err('delivery_before_issue'))
  })

  it('refuses an offense after issue', async () => {
    expect(await issue({ offenseOn: d('2027-03-05'), offenseAtMinute: 900 })).toEqual(
      err('offense_after_issue'),
    )
  })

  it('refuses a date after town today', async () => {
    expect(await issue({ issuedOn: d('2027-03-06') })).toEqual(err('future_date'))
  })

  it('refuses a building code finding and a finding with no open offer', async () => {
    const building = await caseWithFinding(handle.db, w, 'building_code')
    expect(await issue({ caseId: building.caseId, findingId: building.findingId })).toEqual(
      err('not_offered'),
    )
    await publishLocalOptions(handle.db, w.admin, { 'xx.code_board': true })
    const later = await caseWithFinding(handle.db, w, 'zoning_ordinance')
    expect(await issue({ caseId: later.caseId, findingId: later.findingId })).toEqual(
      err('not_offered'),
    )
  })

  it('refuses an undesignated officer and a second open citation on the finding', async () => {
    expect(
      await issueCitation(
        handle.db,
        store,
        w.inspector,
        validInput(caseId, findingId, w.entryId),
        signal,
        CITATION_NOW,
      ),
    ).toEqual(err('not_designated'))
    must(await issue())
    expect(await issue()).toEqual(err('citation_open'))
    expect(
      await issueCitation(
        handle.db,
        store,
        w.admin,
        validInput(caseId, findingId, w.entryId),
        signal,
        CITATION_NOW,
      ),
    ).toEqual(err('forbidden'))
  })

  it('refuses without a citation rule', async () => {
    setActivePackForTest(XX_WITH_CODE_BOARD)
    expect(await issue()).toEqual(err('no_citation_rule'))
  })

  it('prints every 65.8825(4) item on the citation', async () => {
    const row = await citationRow(must(await issue()).citationId)
    if (row.documentId === null) throw new Error('no document')
    const text = (await pdfWording(await downloadObject(handle.db, store, row.documentId))).replace(
      /\s+/g,
      ' ',
    )
    for (const line of [
      'CT-2027-0001',
      'March 5, 2027',
      '2:00 PM',
      'Robin Renter',
      '14 Birch Lane',
      'March 4, 2027',
      '9:30 AM',
      'Vellmora Zoning Code 7.2',
      'Ira Inspector',
      'Fine if you do not contest this citation: $50.00.',
      'Most the board may impose if you contest it: $250.00.',
      'By March 12, 2027, pay the fine of $50.00',
      'Deliver the payment or request to Dana Clerk.',
      'Not paying or contesting in time waives the hearing and the appeal.',
    ]) {
      expect(text).toContain(line)
    }
    expect(findIsoDates(text)).toEqual([])
  })
})
