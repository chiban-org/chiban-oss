import { and, asc, eq, like } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, enforcementFines } from '@/db/schema'
import { casePlanCitationsById } from '@/features/citations/citationPlan'
import { liveFinalOrderOf } from '@/features/citations/finalOrders'
import { recordCitationResponse, withdrawCitation } from '@/features/citations/responses'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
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

async function viewOf(caseId: string) {
  const plan = (await casePlanCitationsById(handle.db, [caseId], d('2027-03-08'), signal)).get(
    caseId,
  )
  const view = plan?.citations[0]
  if (view === undefined) throw new Error('no citation view')
  const { state, responseDue, responseKind, responseReceivedOn, withdrawnReason } = view.citation
  return {
    status: state,
    responseKind,
    responseReceivedOn,
    withdrawnReason,
    due: {
      due: responseDue.due,
      startDate: responseDue.startDate,
      startEvent: responseDue.startEvent,
      ruleKey: responseDue.ruleKey,
      rolledFrom: responseDue.rolledFrom,
      countingMethod: responseDue.countingMethod,
      consequence: responseDue.consequence,
    },
  }
}

async function citationAudits(citationId: string) {
  const rows = await handle.db
    .select({ action: auditLog.action, actorKind: auditLog.actorKind })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, citationId), like(auditLog.action, 'enforcement.citation%')))
    .orderBy(asc(auditLog.at))
  return rows.map((r) => `${r.action} by ${r.actorKind}`)
}

async function finesOf(caseId: string) {
  const rows = await handle.db
    .select()
    .from(enforcementFines)
    .where(eq(enforcementFines.caseId, caseId))
    .orderBy(asc(enforcementFines.createdAt))
  return rows.map((f) => [f.amountCents, f.imposedOn, f.recordedBy === null ? 'system' : 'staff'])
}

const daily = (today: string) =>
  runJob(handle.db, clocksDailyJob, { today: d(today) }, signal).then((r) => r.ok)

const respond = (citationId: string, kind: 'paid' | 'hearing_requested', on: string) =>
  recordCitationResponse(handle.db, w.staff, { citationId, kind, receivedOn: d(on) }, signal, LATER)

const ISSUED_DUE = {
  due: '2027-03-12',
  startDate: '2027-03-05',
  startEvent: 'citation_issued',
  ruleKey: 'xx.enf.citation_response',
  rolledFrom: null,
  countingMethod:
    '7 calendar days after 2027-03-05. Start day excluded, last day included (Vellmora Calendar Act 2). A last day on a Saturday, Sunday, or legal holiday moves to the next business day (Vellmora Calendar Act 7).',
  consequence: 'The citation becomes a final order and the appeal is waived.',
}

describe('citation parity', () => {
  it('issues a citation with a seven-day response due', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    expect(await viewOf(caseId)).toEqual({
      status: 'issued',
      responseKind: null,
      responseReceivedOn: null,
      withdrawnReason: null,
      due: ISSUED_DUE,
    })
    expect(await citationAudits(citationId)).toEqual(['enforcement.citation_issued by user'])
  })

  it('records a payment with its fine, and a hearing request without one', async () => {
    const paid = await issuedCitation(handle.db, store, w)
    expect(await respond(paid.citationId, 'paid', '2027-03-09')).toEqual({
      ok: true,
      value: { supersededFinalOrderId: null },
    })
    expect(await viewOf(paid.caseId)).toMatchObject({
      status: 'paid',
      responseKind: 'paid',
      responseReceivedOn: '2027-03-09',
    })
    expect(await finesOf(paid.caseId)).toEqual([[5000, '2027-03-09', 'staff']])
    const requested = await issuedCitation(handle.db, store, w)
    expect((await respond(requested.citationId, 'hearing_requested', '2027-03-10')).ok).toBe(true)
    expect(await viewOf(requested.caseId)).toMatchObject({ status: 'hearing_requested' })
    expect(await finesOf(requested.caseId)).toEqual([])
    expect(await citationAudits(requested.citationId)).toEqual([
      'enforcement.citation_issued by user',
      'enforcement.citation_response by user',
    ])
  })

  it('refuses responses outside the window and before issue', async () => {
    const { citationId } = await issuedCitation(handle.db, store, w)
    expect((await respond(citationId, 'paid', '2027-03-04')).ok).toBe(false)
    expect(await respond(citationId, 'paid', '2027-03-04')).toMatchObject({ error: 'before_issue' })
    expect(await respond(citationId, 'paid', '2027-03-13')).toMatchObject({ error: 'late' })
  })

  it('withdraws an open citation with a reason, and refuses one past its due', async () => {
    const open = await issuedCitation(handle.db, store, w)
    const withdraw = (citationId: string, reason: string, now: Date) =>
      withdrawCitation(handle.db, w.staff, { citationId, reason }, signal, now)
    const early = new Date('2027-03-08T17:00:00Z')
    expect(await withdraw(open.citationId, '  ', early)).toMatchObject({ error: 'reason_required' })
    expect(await withdraw(open.citationId, 'Wrong address.', early)).toEqual({
      ok: true,
      value: undefined,
    })
    expect(await viewOf(open.caseId)).toMatchObject({
      status: 'withdrawn',
      withdrawnReason: 'Wrong address.',
    })
    const late = await issuedCitation(handle.db, store, w)
    expect(await withdraw(late.citationId, 'Too late.', LATER)).toMatchObject({
      error: 'final_order',
    })
  })

  it('enters the default order through the daily job the day after the due', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    expect(await daily('2027-03-12')).toBe(true)
    expect(await viewOf(caseId)).toMatchObject({ status: 'issued' })
    expect(await daily('2027-03-13')).toBe(true)
    expect(await viewOf(caseId)).toMatchObject({ status: 'final_order' })
    expect(await liveFinalOrderOf(handle.db, citationId)).toMatchObject({
      kind: 'default_no_response',
      enteredOn: '2027-03-13',
      appealWaived: true,
      appealDue: null,
      noticeSentOn: null,
      enteredBy: null,
    })
    expect(await finesOf(caseId)).toEqual([[5000, '2027-03-13', 'system']])
    expect(await citationAudits(citationId)).toEqual([
      'enforcement.citation_issued by user',
      'enforcement.citation_final_order by system',
    ])
    expect(await daily('2027-03-14')).toBe(true)
    expect(await finesOf(caseId)).toHaveLength(1)
  })

  it('supersedes the default with a timely response entered late', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    await daily('2027-03-13')
    const orderId = (await liveFinalOrderOf(handle.db, citationId))?.id
    expect(await respond(citationId, 'hearing_requested', '2027-03-11')).toEqual({
      ok: true,
      value: { supersededFinalOrderId: orderId },
    })
    expect(await liveFinalOrderOf(handle.db, citationId)).toBeNull()
    expect(await finesOf(caseId)).toEqual([])
    expect(await viewOf(caseId)).toMatchObject({ status: 'hearing_requested' })
  })

  it('moves the due once for a closure on the due day, and defaults the day after the moved due', async () => {
    const { caseId, citationId } = await issuedCitation(handle.db, store, w)
    const closed = await addOneOffClosure(
      handle.db,
      w.admin,
      { closedOn: d('2027-03-12'), reason: 'Storm' },
      signal,
      new Date('2027-03-08T15:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect((await viewOf(caseId)).due).toEqual({
      ...ISSUED_DUE,
      due: '2027-03-15',
      rolledFrom: '2027-03-12',
    })
    expect(await daily('2027-03-15')).toBe(true)
    expect(await liveFinalOrderOf(handle.db, citationId)).toBeNull()
    expect(await daily('2027-03-16')).toBe(true)
    expect(await liveFinalOrderOf(handle.db, citationId)).toMatchObject({
      enteredOn: '2027-03-16',
    })
  })

  it('counts the response in business days when the option holds at issue', async () => {
    await publishLocalOptions(handle.db, w.admin, {
      ...XX_CITATION_OPTIONS_ON,
      'xx.citation_business_days': true,
    })
    const { caseId } = await issuedCitation(handle.db, store, w)
    expect((await viewOf(caseId)).due).toEqual({
      ...ISSUED_DUE,
      due: '2027-03-16',
      countingMethod:
        '7 business days after 2027-03-05. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (Vellmora Calendar Act 3). Does not move after counting.',
    })
  })
})
