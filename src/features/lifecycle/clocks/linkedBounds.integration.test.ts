import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runClockStep } from '@/features/lifecycle/runner/clockStep'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LinkedFloorWorld,
  setupLinkedFloor,
  zoningClock,
} from '@/test/packs/xx/vocabulary/clockEventsBoundsWorld'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let floor: LinkedFloorWorld

async function record(
  ref: LinkedFloorWorld['zoning'],
  key: string,
  entries: Record<string, string>,
  on: string,
) {
  return await submitPanelForm(handle.db, floor.world.staff, ref, key, entries, at(on))
}

beforeEach(async () => {
  handle = await makeTestDb()
  floor = await setupLinkedFloor(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a floor from a linked case (Vellmora Permit Act 21)', () => {
  it('raises the zoning deadline to 35 days after the wetlands decision, once', async () => {
    expect(
      await record(floor.zoning, 'start_zoning_review', { acted_on: '2027-07-01' }, '2027-07-01'),
    ).toMatchObject({ ok: true })
    expect(await zoningClock(handle.db, floor.zoning)).toEqual({
      currentDue: '2027-08-05',
      adjustments: [],
    })
    expect(
      await record(
        floor.wetlands,
        'decide',
        { acted_on: '2027-07-08', outcome: 'approved' },
        '2027-07-08',
      ),
    ).toMatchObject({ ok: true })
    const raised = { currentDue: '2027-08-12', adjustments: [['statutory_floor', 7]] }
    expect(await zoningClock(handle.db, floor.zoning)).toEqual(raised)
    const row = await loadCaseRow(handle.db, floor.zoning)
    await handle.db.transaction((tx) =>
      runClockStep(
        tx,
        {
          ref: floor.zoning,
          lifecycle: pinnedLifecycle(
            loadPack(),
            row?.lifecycleKey ?? '',
            row?.lifecycleVersion ?? 0,
          ),
          emitted: [],
          entered: null,
          decisionFacts: {},
          now: at('2027-07-09'),
        },
        signal,
      ),
    )
    expect(await zoningClock(handle.db, floor.zoning)).toEqual(raised)
  })

  it('applies the floor to a zoning clock recorded after the wetlands decision', async () => {
    expect(
      await record(
        floor.wetlands,
        'decide',
        { acted_on: '2027-07-08', outcome: 'approved' },
        '2027-07-08',
      ),
    ).toMatchObject({ ok: true })
    expect(
      await record(floor.zoning, 'start_zoning_review', { acted_on: '2027-07-01' }, '2027-07-09'),
    ).toMatchObject({ ok: true })
    expect(await zoningClock(handle.db, floor.zoning)).toEqual({
      currentDue: '2027-08-12',
      adjustments: [['statutory_floor', 7]],
    })
  })
})
