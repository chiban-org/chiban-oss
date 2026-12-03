import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, enforcementCases } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { liveFinalOrderOf, recordFinalOrderNotice } from '@/features/citations/finalOrders'
import { recordCitationResponse } from '@/features/citations/responses'
import { setCaseStatus } from '@/features/enforcement/cases'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let caseId = ''
let citationId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ caseId, citationId } = await issuedCitation(handle.db, store, w))
  await handle.db.transaction((tx) => enterDefaultFinalOrders(tx, d('2027-03-13'), signal))
  const order = await liveFinalOrderOf(handle.db, citationId)
  const noticed = await recordFinalOrderNotice(
    handle.db,
    store,
    w.staff,
    { finalOrderId: order?.id ?? '', sentOn: d('2027-03-15'), method: 'first_class_mail' },
    signal,
    LATER,
  )
  if (!noticed.ok) throw new Error(noticed.error)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function caseRow() {
  const [row] = await handle.db
    .select()
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  if (row === undefined) throw new Error('no case')
  return row
}

async function moveTo(to: 'resolved' | 'closed') {
  const moved = await setCaseStatus(
    handle.db,
    w.staff,
    { caseId, to, reason: 'Done.', expectedRowVersion: (await caseRow()).rowVersion },
    signal,
    LATER,
  )
  if (!moved.ok) throw new Error(moved.error)
}

describe('a timely response that supersedes a default order on a finished case', () => {
  it.each([
    ['resolved'],
    ['closed'],
  ] as const)('reopens a %s case to violation_found and audits it', async (finished) => {
    await moveTo('resolved')
    if (finished === 'closed') await moveTo('closed')
    const response = await recordCitationResponse(
      handle.db,
      w.staff,
      { citationId, kind: 'hearing_requested', receivedOn: d('2027-03-11') },
      signal,
      LATER,
    )
    expect(response.ok).toBe(true)
    expect(await caseRow()).toMatchObject({
      status: 'violation_found',
      closedOn: null,
      closureReason: null,
    })
    const reopened = await handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'enforcement.case_reopened'), eq(auditLog.entityId, caseId)))
    expect(reopened).toHaveLength(1)
    expect(reopened[0]?.before).toMatchObject({ status: finished })
  })
})
