import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedByMove } from '@/test/issuedByMove'
import {
  XX_ACTIVE_PERMIT,
  XX_ACTIVITY_KEY,
  XX_ACTIVITY_RESTART,
  XX_WORK_INSPECTED,
} from '@/test/packs/xx/vocabulary/clockEventsRestart'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let ref: CaseRef

async function activityClocks() {
  return (await clocksForCase(handle.db, ref))
    .filter((c) => c.ruleKey === XX_ACTIVITY_KEY)
    .map((c) => [c.startDate, c.currentDue, c.status, c.supersededReason])
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_ACTIVITY_RESTART)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'ACT',
    appTypeBody({
      key: 'ACT',
      prefix: 'ACT',
      classification: XX_ACTIVE_PERMIT,
      bindings: [XX_ACTIVITY_KEY],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  const made = await issuedByMove(handle.db, world, {
    issuedOn: '2027-01-15',
    now: at('2027-01-15'),
    typeKey: 'ACT',
  })
  ref = { kind: 'application', id: made.applicationId }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an inactivity clock (Vellmora Permit Act 24)', () => {
  it('restarts from each qualifying event', async () => {
    expect(await activityClocks()).toEqual([['2027-01-15', '2028-01-17', 'running', null]])
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        ref,
        'record_work_inspected',
        { acted_on: '2027-06-01' },
        at('2027-06-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await activityClocks()).toEqual([
      ['2027-01-15', '2028-01-17', 'superseded', 'restarted'],
      ['2027-06-01', '2028-06-01', 'running', null],
    ])
  })

  it('does not restart on an event dated before the clock started', async () => {
    await handle.db.transaction((tx) =>
      emitCaseEvent(tx, ref, XX_WORK_INSPECTED, '2027-01-10' as CivilDate, signal, {
        now: at('2027-02-01'),
      }),
    )
    expect(await activityClocks()).toEqual([['2027-01-15', '2028-01-17', 'running', null]])
  })

  it('restarts an anchored clock from the qualifying event, not its anchor', async () => {
    const m = XX_ACTIVITY_RESTART.manifest
    const rules = m.rules.map((r) =>
      r.key === XX_ACTIVITY_KEY ? { ...r, anchorEvent: 'issued' } : r,
    )
    setActivePackForTest({ ...XX_ACTIVITY_RESTART, manifest: { ...m, rules } })
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        ref,
        'record_work_inspected',
        { acted_on: '2027-06-01' },
        at('2027-06-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await activityClocks()).toEqual([
      ['2027-01-15', '2028-01-17', 'superseded', 'restarted'],
      ['2027-06-01', '2028-06-01', 'running', null],
    ])
  })
})
