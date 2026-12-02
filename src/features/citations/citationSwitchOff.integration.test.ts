import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { recordCitationHearing } from '@/features/citations/hearingOutcome'
import { recordCitationHearingNotice, scheduleCitationHearing } from '@/features/citations/hearings'
import { issueCitation } from '@/features/citations/issue'
import { recordCitationResponse } from '@/features/citations/responses'
import { recordFinding } from '@/features/enforcement/findings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  codeBoardMeeting,
  FINDING_FACTS,
  HEARING_REQUEST_NOW,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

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

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

async function secondFinding(caseId: string): Promise<string> {
  return must(
    await recordFinding(
      handle.db,
      w.staff,
      {
        caseId,
        provisionKind: 'zoning_ordinance',
        provisionRef: 'Vellmora Zoning Code 7.2',
        facts: FINDING_FACTS,
        inspectionDate: '2027-02-20',
      },
      signal,
      CITATION_NOW,
    ),
  ).findingId
}

function cite(caseId: string, findingId: string) {
  return issueCitation(
    handle.db,
    store,
    w.staff,
    validInput(caseId, findingId, w.entryId),
    signal,
    CITATION_NOW,
  )
}

describe('a town switches the code enforcement board off with citations open', () => {
  it('keeps citations issued before the switch running and refuses cases opened after it', async () => {
    const caseA = await caseWithFinding(handle.db, w)
    const silent = must(await cite(caseA.caseId, caseA.findingId))
    const contested = must(await cite(caseA.caseId, await secondFinding(caseA.caseId)))
    must(
      await recordCitationResponse(
        handle.db,
        w.staff,
        {
          citationId: contested.citationId,
          kind: 'hearing_requested',
          receivedOn: d('2027-03-10'),
        },
        signal,
        HEARING_REQUEST_NOW,
      ),
    )
    const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
    await publishLocalOptions(handle.db, w.admin, {
      'xx.code_board': false,
      'xx.code_board_zoning': false,
    })
    const caseB = await caseWithFinding(handle.db, w)

    expect(
      await handle.db.transaction((tx) => enterDefaultFinalOrders(tx, d('2027-03-13'), signal)),
    ).toEqual({ entered: [silent.citationId], failures: [] })

    const { hearingId } = must(
      await scheduleCitationHearing(
        handle.db,
        w.staff,
        { citationId: contested.citationId, meetingId },
        signal,
        new Date('2027-04-01T16:00:00Z'),
      ),
    )
    must(
      await recordCitationHearingNotice(
        handle.db,
        w.staff,
        { hearingId, sentOn: d('2027-04-02'), method: 'certified_mail' },
        signal,
        new Date('2027-04-02T16:00:00Z'),
      ),
    )
    must(
      await recordCitationHearing(
        handle.db,
        store,
        w.staff,
        {
          hearingId,
          result: {
            appeared: true,
            outcome: 'upheld',
            findings: 'Cars were parked in the front yard.',
            orderIssuedOn: d('2027-04-13'),
            fineCents: 20000,
            remedy: null,
          },
        },
        signal,
        new Date('2027-04-13T20:00:00Z'),
      ),
    )
    expect((await liveFinalOrderOf(handle.db, contested.citationId))?.appealDue?.due).toBe(
      '2027-05-13',
    )

    expect(await cite(caseB.caseId, caseB.findingId)).toEqual(err('not_offered'))
    expect((await cite(caseA.caseId, await secondFinding(caseA.caseId))).ok).toBe(true)
  })
})
