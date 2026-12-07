import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { XX_HM } from '@/test/packs/xx/holdKinds'
import type { CivilDate } from '@/types/civilDate'
import { excludedDaysByKind } from './excludedDays'

let handle: TestDb
let w: HoldModelWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db)
  app = await w.open()
  await w.moveOn(app, 'deficiency_notice', '2027-04-11')
  await w.moveOn(app, 'pause_for_review', '2027-04-21')
  await w.moveOn(app, 'cure_deficiency', '2027-05-01')
  await w.moveOn(app, 'resume_review', '2027-05-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const excludedOn = async (until: string) =>
  await excludedDaysByKind(handle.db, (await w.clockOf(app, XX_HM.overall)).id, until as CivilDate)

describe('excluded days by ground, read from the stored pauses', () => {
  it('counts each ground from its own placement, and the union for tolling', async () => {
    expect(await excludedOn('2027-06-01')).toEqual({ 'xx.deficiency': 20, 'xx.review_pause': 20 })
    expect((await w.clockOf(app, XX_HM.overall)).currentDue).toBe('2027-08-29')
  })

  it('stops counting at the date asked for, even inside a closed span', async () =>
    expect(await excludedOn('2027-04-25')).toEqual({ 'xx.deficiency': 14, 'xx.review_pause': 4 }))
})
