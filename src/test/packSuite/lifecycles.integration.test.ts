import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_SCENARIOS } from '@/test/packs/xx/scenarios'

const SUITE = { id: 'xx', pack: XX_LIFECYCLE, scenarios: XX_SCENARIOS } as const
const RECONSIDERED = 'decided then reconsidered'
const SILENCE = 'granted by silence on a rolled deadline'

const vote = (outcome: string, on: string) => ({
  outcome,
  voted_on: on,
  motion: 'Move to decide',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
})

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await releaseSuitePack()
  await handle.drop()
})

async function openAndTakeUp() {
  await selectSuitePack(SUITE)
  const fx = await import('@/test/lifecycleFixtures')
  const { lifecyclePinText } = await import('@/test/packSuite/lifecycles')
  const world = await fx.setupLifecycleWorld(handle.db)
  const ref: CaseRef = await fx.openSiteReview(handle.db, world, '2027-01-04')
  await fx.move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
  return { fx, world, ref, text: () => lifecyclePinText(handle.db, ref) }
}

describe('the xx review lifecycle end to end', () => {
  it('does not meet a reopened decision clock with the earlier decision', async () => {
    const { fx, world, ref, text } = await openAndTakeUp()
    await fx.move(handle.db, world, ref, 'decide', vote('grant', '2027-02-10'), '2027-02-10')
    await fx.move(handle.db, world, ref, 'reconsider', vote('reopen', '2027-03-01'), '2027-03-01')
    expect(await fx.clockRows(handle.db, ref)).toEqual([
      [
        'xx.sr.decision',
        '2027-01-15',
        '2027-02-15',
        '2027-02-14',
        '2027-02-15',
        'met',
        '2027-02-10',
      ],
      ['xx.sr.record_grant', '2027-02-10', '2027-05-11', null, '2027-05-11', 'running', null],
      ['xx.sr.decision', '2027-03-01', '2027-03-31', null, '2027-03-31', 'running', null],
    ])
    await fx.move(handle.db, world, ref, 'decide', vote('deny', '2027-03-18'), '2027-03-18')
    expect((await fx.clockRows(handle.db, ref))[2]).toEqual([
      'xx.sr.decision',
      '2027-03-01',
      '2027-03-31',
      null,
      '2027-03-31',
      'met',
      '2027-03-18',
    ])
    expect(
      await fx.eventRows(handle.db, ref).then((rows) => rows.map((e) => `${e[0]} ${e[1]}`)),
    ).toEqual([
      'received 2027-01-04',
      'completed 2027-01-15',
      'xx.review_opened 2027-01-15',
      'decided 2027-02-10',
      'xx.review_opened 2027-03-01',
      'decided 2027-03-18',
    ])
    const { loadCaseRow } = await import('@/features/lifecycle/store/caseRow')
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'turned_down' })
    await expectPin('xx', 'lifecycles', await text(), RECONSIDERED)
  })

  it('dates the outcome and the court window on the unrolled deadline, not the run day', async () => {
    const { fx, ref, text } = await openAndTakeUp()
    await fx.runClocksDaily(handle.db, '2027-02-16')
    expect((await fx.transitionRows(handle.db, ref)).at(-1)).toEqual([
      'grant_by_silence',
      'before_land_board',
      'granted_by_silence',
      'grant',
      'staff_action',
      '2027-02-14',
    ])
    expect((await fx.eventRows(handle.db, ref)).slice(-2)).toEqual([
      ['decided', '2027-02-14', 'reserved'],
      ['xx.granted_by_silence', '2027-02-14', 'transition'],
    ])
    expect(await fx.clockRows(handle.db, ref)).toEqual([
      ['xx.sr.decision', '2027-01-15', '2027-02-15', '2027-02-14', '2027-02-15', 'lapsed', null],
      ['xx.sr.court_window', '2027-02-14', '2027-03-16', null, '2027-03-16', 'running', null],
    ])
    await expectPin('xx', 'lifecycles', await text(), SILENCE)
  })

  it('records one pin per case', () => {
    expectPinSet('xx', 'lifecycles', [RECONSIDERED, SILENCE])
  })
})
