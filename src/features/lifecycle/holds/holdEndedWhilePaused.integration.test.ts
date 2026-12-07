import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { XX_HM } from '@/test/packs/xx/holdKinds'

let handle: TestDb
let w: HoldModelWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db)
  app = await w.open()
  await w.moveOn(app, 'deficiency_notice', '2027-04-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an event that ends a paused clock without releasing its hold', () => {
  it('leaves the clocks ended when the hold later releases', async () => {
    await w.moveOn(app, 'receive_response', '2027-05-01')
    await w.moveOn(app, 'cure_deficiency', '2027-05-10')
    expect((await w.clockOf(app, XX_HM.overall)).status).toBe('superseded')
    expect((await w.clockOf(app, XX_HM.completeness)).status).toBe('met')
  })
})
