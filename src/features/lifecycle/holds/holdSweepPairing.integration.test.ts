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
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the sweep pairs a hold with the clocks of its own episode', () => {
  it('does not release a new hold by a limit clock from an earlier episode', async () => {
    await w.moveOn(app, 'mark_incomplete', '2027-04-11')
    await w.moveOn(app, 'receive_response', '2027-05-01')
    await w.moveOn(app, 'mark_incomplete', '2027-10-12')
    await w.sweepInOwnTransaction('2027-10-13')
    expect(await w.holdRows(app)).toEqual([
      { holdKind: XX_HM.incomplete, placedOn: '2027-04-11', releasedOn: '2027-05-01' },
      { holdKind: XX_HM.incomplete, placedOn: '2027-10-12', releasedOn: null },
    ])
  })

  it('gives a second episode a limit clock of its own that releases it', async () => {
    await w.moveOn(app, 'mark_incomplete', '2027-04-11')
    await w.moveOn(app, 'receive_response', '2027-05-01')
    expect((await w.clockOf(app, XX_HM.incompleteLimit)).status).toBe('superseded')
    await w.moveOn(app, 'mark_incomplete', '2027-10-12')
    expect((await w.clockOf(app, XX_HM.incompleteLimit)).status).toBe('running')
    await w.sweepInOwnTransaction('2028-05-01')
    const second = (await w.holdRows(app)).at(-1)
    expect(second).toMatchObject({ holdKind: XX_HM.incomplete, placedOn: '2027-10-12' })
    expect(second?.releasedOn).not.toBeNull()
  })

  it('reads each limit clock again after a release moved its due date', async () => {
    await w.moveOn(app, 'start_waits', '2027-04-11')
    await w.sweepInOwnTransaction('2027-05-05')
    expect(await w.holdRows(app)).toEqual([
      { holdKind: XX_HM.firstWait, placedOn: '2027-04-11', releasedOn: '2027-04-22' },
      { holdKind: XX_HM.secondWait, placedOn: '2027-04-11', releasedOn: null },
    ])
    expect((await w.clockOf(app, XX_HM.secondWaitLimit)).currentDue).toBe('2027-06-02')
  })
})
