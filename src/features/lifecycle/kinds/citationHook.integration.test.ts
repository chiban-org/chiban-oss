import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseLinks, citationFinalOrders, citations, clocks } from '@/db/schema'
import { scheduleCitationHearing } from '@/features/citations/hearings'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type CitationWorld,
  citationWorld,
  codeBoardMeeting,
  issuedCitation,
  requestedCitation,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_CLOCKS } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const RESPONSE_KEY = 'xx.enf.citation_response'
const XX_CITATION_RESPONSE = XX_CITATION_CLOCKS[0]
const TODAY_RESPONSE_DUE = {
  ruleKey: RESPONSE_KEY,
  ruleVersion: 1,
  packVersion: '0.17.0',
  startEvent: 'citation_issued',
  startDate: '2027-03-05',
  countingMethod:
    '7 calendar days after 2027-03-05. Start day excluded, last day included (Vellmora Calendar Act 2). A last day on a Saturday, Sunday, or legal holiday moves to the next business day (Vellmora Calendar Act 7).',
  due: '2027-03-12',
  rolledFrom: null,
  consequence: 'The citation becomes a final order and the appeal is waived.',
}
const TODAY_CLOSURE_DUE = '2027-03-15'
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

const refOf = (citationId: string): CaseRef => ({ kind: 'citation', id: citationId })

async function issueXxCitation(): Promise<CaseRef & { caseId: string }> {
  const issued = await issuedCitation(handle.db, store, w)
  return { ...refOf(issued.citationId), caseId: issued.caseId }
}

async function clockOf(ref: CaseRef, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)),
    )
  if (row === undefined) throw new Error(`no clock ${ruleKey}`)
  return row
}

async function lastMoveOf(ref: CaseRef) {
  return (await caseTransitionsFor(handle.db, ref)).at(-1)
}

async function finalOrdersOf(ref: CaseRef) {
  return await handle.db
    .select()
    .from(citationFinalOrders)
    .where(eq(citationFinalOrders.citationId, ref.id))
    .orderBy(asc(citationFinalOrders.createdAt))
}

describe('the citation hook', () => {
  it('opens the citation pinned and linked to its case', async () => {
    const citation = await issueXxCitation()
    expect(await loadCaseRow(handle.db, citation)).toMatchObject({
      state: 'issued',
      stateCategory: 'open',
      lifecycleKey: 'xx.citation',
      rowVersion: 1,
    })
    const [link] = await handle.db
      .select()
      .from(caseLinks)
      .where(and(eq(caseLinks.fromKind, 'citation'), eq(caseLinks.fromId, citation.id)))
    expect(link).toMatchObject({
      linkKind: 'xx.citation_of',
      toKind: 'enforcement_case',
      toId: citation.caseId,
    })
  })

  it('starts the response clock at issue', async () => {
    const citation = await issueXxCitation()
    expect(await clockOf(citation, RESPONSE_KEY)).toMatchObject({
      caseKind: 'citation',
      startDate: '2027-03-05',
      currentDue: '2027-03-12',
      status: 'running',
    })
  })

  it('enters the default order by law the day after the due', async () => {
    const citation = await issueXxCitation()
    const swept = await handle.db.transaction((tx) =>
      sweepLifecycleOutcomes(tx, d('2027-03-13'), signal),
    )
    expect(swept.fired).toContain(`citation:${citation.id}`)
    expect(await loadCaseRow(handle.db, citation)).toMatchObject({ state: 'final_order' })
    const move = await lastMoveOf(citation)
    expect(move).toMatchObject({
      transitionKey: 'default',
      effectiveOn: '2027-03-13',
      firedOn: '2027-03-13',
    })
    expect(await finalOrdersOf(citation)).toEqual([
      expect.objectContaining({
        kind: 'default_no_response',
        enteredOn: '2027-03-13',
        appealWaived: true,
        caseTransitionId: move?.id,
      }),
    ])
    const [row] = await handle.db.select().from(citations).where(eq(citations.id, citation.id))
    expect(row?.status).toBe('final_order')
  })

  it('prints the same due snapshot from the clock row', async () => {
    const citation = await issueXxCitation()
    if (XX_CITATION_RESPONSE === undefined) throw new Error('no response rule')
    expect(subjectDueOfClock(await clockOf(citation, RESPONSE_KEY), XX_CITATION_RESPONSE)).toEqual(
      TODAY_RESPONSE_DUE,
    )
  })

  it('moves the response clock once when an office closure covers the due', async () => {
    const citation = await issueXxCitation()
    const closed = await addOneOffClosure(
      handle.db,
      w.admin,
      { closedOn: d('2027-03-12'), reason: 'Storm' },
      signal,
      new Date('2027-03-08T15:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await clockOf(citation, RESPONSE_KEY)).toMatchObject({
      currentDue: TODAY_CLOSURE_DUE,
      rolledFrom: '2027-03-12',
    })
  })

  it('starts no hearing notice or appeal clock row', async () => {
    const { citationId } = await requestedCitation(handle.db, store, w)
    const meetingId = await codeBoardMeeting(handle.db, w, '2027-04-13')
    const scheduled = await scheduleCitationHearing(
      handle.db,
      w.staff,
      { citationId, meetingId },
      signal,
      new Date('2027-04-01T16:00:00Z'),
    )
    expect(scheduled.ok).toBe(true)
    expect((await clocksForCase(handle.db, refOf(citationId))).map((c) => c.ruleKey)).toEqual([
      RESPONSE_KEY,
    ])
  })
})
