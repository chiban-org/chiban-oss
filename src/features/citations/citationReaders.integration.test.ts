import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { meetingCitationHearings, scheduleCitationHearing } from '@/features/citations/hearings'
import { withdrawCitation } from '@/features/citations/responses'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  issuedCitation,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { detailOn, planOf as workPlanOf } from '@/test/packSuite/enforcement'
import { planRows } from '@/test/packSuite/renderCases'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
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

async function planOf(caseId: string, today: string) {
  const detail = await detailOn(handle.db, w.staff, caseId, d(today))
  const citation = detail.citation
  return {
    rows: planRows(workPlanOf(detail)),
    statuses: (citation?.citations ?? []).map((v) => v.citation.status),
    latest: citation?.citation?.status ?? null,
  }
}

describe('citation readers', () => {
  it('reads an issued citation', async () => {
    const { caseId } = await issuedCitation(handle.db, store, w)
    expect(await planOf(caseId, '2027-03-08')).toMatchInlineSnapshot(`
      {
        "latest": "issued",
        "rows": [
          [
            "Summary",
            "Waiting on: Respondent (Robin Renter). Pay the fine or ask for a hearing. Response due March 12, 2027, 4 days left.",
          ],
          [
            "Now",
            "Pay the fine or ask for a hearing",
            "Pay the fine or ask for a hearing",
            "Respondent (Robin Renter)",
            "none",
          ],
          [
            "Due",
            "Response due",
            "2027-03-12",
            "4",
          ],
          [
            "Before the order is issued",
            "Finding recorded",
            "done",
            "",
          ],
          [
            "Before the order is issued",
            "Notice of violation sent",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Receipt of the notice recorded",
            "open",
            "Penalty accrual starts when written notice is received.",
          ],
          [
            "Before the order is issued",
            "Order drafted",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Order issued",
            "open",
            "Only an officer on record as designated by the town can issue the order.",
          ],
          [
            "Held",
            "none",
          ],
        ],
        "statuses": [
          "issued",
        ],
      }
    `)
  })

  it('reads a citation with a hearing requested and scheduled, and the agenda line', async () => {
    const { caseId, citationId } = await requestedCitation(handle.db, store, w)
    const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
    const scheduled = await scheduleCitationHearing(
      handle.db,
      w.staff,
      { citationId, meetingId },
      signal,
      new Date('2027-04-01T16:00:00Z'),
    )
    expect(scheduled.ok).toBe(true)
    expect(await planOf(caseId, '2027-04-01')).toMatchInlineSnapshot(`
      {
        "latest": "hearing_requested",
        "rows": [
          [
            "Summary",
            "Waiting on: Town. Send the hearing notice. Hearing notice due April 6, 2027, 5 days left.",
          ],
          [
            "Now",
            "Send the hearing notice",
            "Send the hearing notice",
            "Town",
            "none",
          ],
          [
            "Due",
            "Hearing notice due",
            "2027-04-06",
            "5",
          ],
          [
            "Before the order is issued",
            "Finding recorded",
            "done",
            "",
          ],
          [
            "Before the order is issued",
            "Notice of violation sent",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Receipt of the notice recorded",
            "open",
            "Penalty accrual starts when written notice is received.",
          ],
          [
            "Before the order is issued",
            "Order drafted",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Order issued",
            "open",
            "Only an officer on record as designated by the town can issue the order.",
          ],
          [
            "Held",
            "none",
          ],
        ],
        "statuses": [
          "hearing_requested",
        ],
      }
    `)
    expect(
      (await meetingCitationHearings(handle.db, meetingId, signal)).map(
        (h) => `${h.citationNumber} ${h.status}`,
      ),
    ).toMatchInlineSnapshot(`
      [
        "CT-2027-0001 scheduled",
      ]
    `)
  })

  it('reads a citation made final by default', async () => {
    const { caseId } = await issuedCitation(handle.db, store, w)
    expect((await runJob(handle.db, clocksDailyJob, { today: d('2027-03-13') }, signal)).ok).toBe(
      true,
    )
    expect(await planOf(caseId, '2027-03-14')).toMatchInlineSnapshot(`
      {
        "latest": "final_order",
        "rows": [
          [
            "Summary",
            "Waiting on: Town. Send the notice of the final order.",
          ],
          [
            "Now",
            "Send the notice of the final order",
            "Send the notice of the final order",
            "Town",
            "none",
          ],
          [
            "Due",
            "none",
          ],
          [
            "Before the order is issued",
            "Finding recorded",
            "done",
            "",
          ],
          [
            "Before the order is issued",
            "Notice of violation sent",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Receipt of the notice recorded",
            "open",
            "Penalty accrual starts when written notice is received.",
          ],
          [
            "Before the order is issued",
            "Order drafted",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Order issued",
            "open",
            "Only an officer on record as designated by the town can issue the order.",
          ],
          [
            "Held",
            "none",
          ],
        ],
        "statuses": [
          "final_order",
        ],
      }
    `)
  })

  it('reads a withdrawn citation', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    const withdrawn = await withdrawCitation(
      handle.db,
      w.staff,
      { citationId, reason: 'Wrong address.' },
      signal,
      new Date('2027-03-08T17:00:00Z'),
    )
    expect(withdrawn.ok).toBe(true)
    expect(await planOf(caseId, '2027-03-08')).toMatchInlineSnapshot(`
      {
        "latest": null,
        "rows": [
          [
            "Summary",
            "Waiting on: Town. Send a notice of violation.",
          ],
          [
            "Now",
            "Send a notice of violation",
            "Send a notice of violation",
            "Town",
            "none",
          ],
          [
            "Due",
            "none",
          ],
          [
            "Before the order is issued",
            "Finding recorded",
            "done",
            "",
          ],
          [
            "Before the order is issued",
            "Notice of violation sent",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Receipt of the notice recorded",
            "open",
            "Penalty accrual starts when written notice is received.",
          ],
          [
            "Before the order is issued",
            "Order drafted",
            "open",
            "",
          ],
          [
            "Before the order is issued",
            "Order issued",
            "open",
            "Only an officer on record as designated by the town can issue the order.",
          ],
          [
            "Held",
            "none",
          ],
        ],
        "statuses": [
          "withdrawn",
        ],
      }
    `)
  })
})
