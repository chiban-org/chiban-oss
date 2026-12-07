import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { appRef, type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { hookSteps } from '@/test/hookCaseSteps'
import { XX_HM } from '@/test/packs/xx/holdKinds'

let handle: TestDb
let w: HoldModelWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db)
  app = await w.open()
  await w.moveOn(app, 'mark_incomplete', '2027-04-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an event that releases a hold and ends a clock the hold paused', () => {
  it('leaves the satisfied clock met and the cancelled clock ended, not running', async () => {
    await w.moveOn(app, 'receive_response', '2027-05-01')
    expect((await w.clockOf(app, XX_HM.completeness)).status).toBe('met')
    expect((await w.clockOf(app, XX_HM.overall)).status).toBe('superseded')
  })

  it('tolls neither ended clock', async () => {
    await w.moveOn(app, 'receive_response', '2027-05-01')
    const steps = hookSteps(handle.db, w.world)
    expect(await steps.adjustmentsOf(appRef(app), XX_HM.completeness)).toEqual([])
    expect(await steps.adjustmentsOf(appRef(app), XX_HM.overall)).toEqual([])
  })
})

describe('a clock ended while another hold still pauses it', () => {
  it('stays ended when the last hold releases', async () => {
    await w.moveOn(app, 'deficiency_notice', '2027-04-15')
    await w.moveOn(app, 'receive_response', '2027-05-01')
    await w.moveOn(app, 'cure_deficiency', '2027-05-10')
    expect((await w.clockOf(app, XX_HM.overall)).status).toBe('superseded')
    expect((await w.clockOf(app, XX_HM.completeness)).status).toBe('met')
  })
})
