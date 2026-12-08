import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { sweep } from '@/test/lifecycleFixtures'
import { XX_CT_DECISION_KEY, XX_LINKED_CEILING } from '@/test/packs/xx/vocabulary/clockEventsBounds'
import {
  type LinkedFloorWorld,
  setupLinkedFloor,
  zoningClock,
} from '@/test/packs/xx/vocabulary/clockEventsBoundsWorld'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let ceiling: LinkedFloorWorld

async function record(
  ref: LinkedFloorWorld['zoning'],
  key: string,
  entries: Record<string, string>,
  recordedOn: string,
) {
  return await submitPanelForm(handle.db, ceiling.world.staff, ref, key, entries, at(recordedOn))
}

async function zoningStatus() {
  const clock = (await clocksForCase(handle.db, ceiling.zoning)).find(
    (c) => c.ruleKey === XX_CT_DECISION_KEY,
  )
  return clock?.status
}

beforeEach(async () => {
  handle = await makeTestDb()
  ceiling = await setupLinkedFloor(handle.db, XX_LINKED_CEILING)
  expect(
    await record(ceiling.zoning, 'start_zoning_review', { acted_on: '2027-07-01' }, '2027-07-01'),
  ).toMatchObject({ ok: true })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const DECIDE = { acted_on: '2027-07-08', outcome: 'approved' }

describe('a ceiling from a linked case (Vellmora Permit Act 21)', () => {
  it('lowers the zoning deadline to 10 days after the wetlands decision', async () => {
    expect(await record(ceiling.wetlands, 'decide', DECIDE, '2027-07-08')).toMatchObject({
      ok: true,
    })
    expect(await zoningClock(handle.db, ceiling.zoning)).toEqual({
      currentDue: '2027-07-19',
      adjustments: [['statutory_exception', -17]],
    })
    expect(await zoningStatus()).toBe('running')
  })

  it('keeps an overdue clock overdue when the ceiling lowers it', async () => {
    await sweep(handle.db, '2027-08-10')
    expect(await zoningStatus()).toBe('overdue')
    expect(await record(ceiling.wetlands, 'decide', DECIDE, '2027-08-10')).toMatchObject({
      ok: true,
    })
    expect(await zoningClock(handle.db, ceiling.zoning)).toEqual({
      currentDue: '2027-07-19',
      adjustments: [['statutory_exception', -17]],
    })
    expect(await zoningStatus()).toBe('overdue')
  })
})
