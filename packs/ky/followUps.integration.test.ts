import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  adopted,
  adoptedWithConditions,
  firedRecommendation,
  followUpClocks,
  lateLegislativeAction,
  setupKyFollowUps,
} from '@/test/kyFollowUpFixtures'
import { moveCase } from '@/test/mapAmendmentMoves'
import { applicationDocument, applicationRow } from '@/test/mapAmendmentSteps'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import { runDaily } from '@/test/packSuite/mapAmendments'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const KY_CERTIFICATE_KEY = 'ky.lurc.certificate'
const KY_MAP_UPDATE_KEY = 'ky.lurc.map_update'
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupKyFollowUps(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const FIRED = {
  commissionVotedOn: d('2027-05-17'),
  result: 'approve_with_conditions' as const,
  conditions: ['No access from Cobb Lane.'],
  sweepOn: d('2027-08-17'),
}

describe('Kentucky follow-ups after a map amendment', () => {
  it('a council adoption with conditions starts both follow-ups from the vote date', async () => {
    const id = await adoptedWithConditions({ votedOn: d('2027-05-03') })
    expect((await followUpClocks(id)).map((c) => [c.ruleKey, c.startDate, c.currentDue])).toEqual([
      [KY_CERTIFICATE_KEY, '2027-05-03', '2027-06-02'],
      [KY_MAP_UPDATE_KEY, '2027-05-03', '2027-06-02'],
    ])
  })

  it('a council adoption without conditions starts the map update only', async () => {
    const id = await adopted({ votedOn: d('2027-05-03') })
    expect((await followUpClocks(id)).map((c) => c.ruleKey)).toEqual([KY_MAP_UPDATE_KEY])
  })

  it('a fired approve-with-conditions recommendation starts both from the unrolled 90th day and carries the commission conditions', async () => {
    const id = await firedRecommendation(FIRED)
    expect((await followUpClocks(id)).map((c) => [c.startDate, c.currentDue])).toEqual([
      ['2027-08-15', '2027-09-14'],
      ['2027-08-15', '2027-09-14'],
    ])
    expect((await loadFollowUpsPanel(handle.db, world.staff, id, signal))?.conditions).toEqual([
      'No access from Cobb Lane.',
    ])
  })

  it('a council vote dated day 80 entered after firing restarts both from the vote date', async () => {
    const id = await firedRecommendation(FIRED)
    await lateLegislativeAction(id, {
      votedOn: d('2027-08-05'),
      result: 'adopted_with_conditions',
      conditions: ['No access from Cobb Lane.'],
      enteredOn: d('2027-08-20'),
    })
    const running = (await followUpClocks(id)).filter((c) => c.status === 'running')
    expect(running.map((c) => [c.startDate, c.currentDue])).toEqual([
      ['2027-08-05', '2027-09-07'],
      ['2027-08-05', '2027-09-07'],
    ])
  })

  it('a late council denial ends both and prompts the clerk fee refund', async () => {
    const id = await firedRecommendation({ ...FIRED, clerkFeesPaid: true })
    await lateLegislativeAction(id, {
      votedOn: d('2027-08-05'),
      result: 'denied',
      enteredOn: d('2027-08-20'),
    })
    const rows = await followUpClocks(id)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((c) => c.status === 'superseded')).toBe(true)
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).not.toBeNull()
  })

  it('an adopted map amendment cannot close while its follow-ups are running', async () => {
    const id = await adoptedWithConditions({ votedOn: d('2027-05-03') })
    const closed = await moveCase(handle.db, world.staff, {
      applicationId: id,
      transitionKey: 'close',
      effectiveOn: d('2027-05-04'),
      payload: {},
    })
    expect(closed.ok ? null : closed.error).toBe('condition_unmet')
    const blocked = await blockedMoves(
      handle.db,
      { kind: 'application', id },
      world.staff,
      signal,
      atSuiteTime(d('2027-05-04')),
    )
    expect(blocked.find((m) => m.transitionKey === 'close')?.reasons.join(' ')).toMatch(
      /Open deadlines remain:.*File the land use restriction certificate with the county clerk/,
    )
    expect((await applicationRow(handle.db, id)).state).toBe('adopted')
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['running', 'running'])
  })

  it('a follow-up on an adopted map amendment goes overdue and still takes a late filing', async () => {
    const id = await adoptedWithConditions({ votedOn: d('2027-05-03') })
    expect((await applicationRow(handle.db, id)).state).toBe('adopted')
    await runDaily(handle.db, d('2027-06-10'))
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['overdue', 'overdue'])
    const documentId = await applicationDocument(handle.db, id, 'Recorded certificate')
    const filed = await recordFollowUpFiling(
      handle.db,
      world.staff,
      {
        applicationId: id,
        kind: 'restriction_certificate',
        filedOn: d('2027-06-09'),
        reference: 'Book 88 page 12',
        documentId,
      },
      signal,
      atSuiteTime(d('2027-06-10')),
    )
    expect(filed.ok && filed.value.late).toBe(true)
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['met', 'overdue'])
  })
})
