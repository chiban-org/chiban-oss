import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  clockRows,
  eventRows,
  type LifecycleWorld,
  openSiteReview,
  runClocksDaily,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  XX_COUNTY_DISAPPROVED,
  XX_REFERRAL,
  XX_REFERRAL_PRESUMED,
  XX_REFERRAL_REPLY,
} from '@/test/packs/xx/vocabulary/stepsReferral'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

function record(key: string, entries: Record<string, string>, day: string) {
  return submitPanelForm(handle.db, world.staff, ref, key, entries, at16(day))
}

async function referred() {
  expect(await record('take_up', { acted_on: '2027-02-02' }, '2027-02-02')).toMatchObject({
    ok: true,
  })
  const sent = await record(
    'refer_to_county',
    { sent_on: '2027-02-02', recipient_name: 'Vellmora County Planning' },
    '2027-02-02',
  )
  expect(sent).toMatchObject({ ok: true })
}

async function replyClock() {
  return (await clockRows(handle.db, ref)).find(([key]) => key === XX_REFERRAL_REPLY)
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_REFERRAL)
  ref = await openSiteReview(handle.db, world, '2027-02-02')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a county referral with a presumed outcome on silence (Vellmora Permit Act 53)', () => {
  it('starts the reply clock and meets it with the reply', async () => {
    await referred()
    expect(await replyClock()).toEqual([
      XX_REFERRAL_REPLY,
      '2027-02-02',
      '2027-03-04',
      null,
      '2027-03-04',
      'running',
      null,
    ])
    const reply = await record(
      'county_reply',
      { outcome: 'disapprove', received_on: '2027-02-19' },
      '2027-02-19',
    )
    expect(reply).toMatchObject({ ok: true })
    expect(await eventRows(handle.db, ref)).toContainEqual([
      XX_COUNTY_DISAPPROVED,
      '2027-02-19',
      'transition',
    ])
    expect(await replyClock()).toMatchObject({ 5: 'met', 6: '2027-02-19' })
  })

  it('records no recommendation by law when the county is silent, and refuses a late reply', async () => {
    await referred()
    await runClocksDaily(handle.db, '2027-03-05')
    expect((await transitionRows(handle.db, ref)).at(-1)).toEqual([
      'presume_no_recommendation',
      'before_land_board',
      null,
      'presumed_no_recommendation',
      'staff_action',
      '2027-03-04',
    ])
    expect(await eventRows(handle.db, ref)).toContainEqual([
      XX_REFERRAL_PRESUMED,
      '2027-03-04',
      'transition',
    ])
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'before_land_board' })
    const blocked = await blockedMoves(handle.db, ref, world.staff, signal, at16('2027-03-08'))
    const hints = blocked.find((b) => b.transitionKey === 'county_reply')
    const { moveRefusal } = await import('@/features/lifecycle/panel/moveRefusals')
    const late = await record(
      'county_reply',
      { outcome: 'approve', received_on: '2027-03-08' },
      '2027-03-08',
    )
    expect(late).toEqual({ ok: false, error: moveRefusal('condition_unmet', hints) })
  })
})
