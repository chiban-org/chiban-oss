import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { runWhileApplicationLocked } from '@/test/lockOrder'
import { XX_HM } from '@/test/packs/xx/holdKinds'

let handle: TestDb
let w: HoldModelWorld
let low: string
let high: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db)
  const ids = [await w.open(), await w.open()].sort()
  low = ids[0] ?? ''
  high = ids[1] ?? ''
  await w.moveOn(high, 'mark_incomplete', '2027-04-11')
  await w.moveOn(low, 'start_answer', '2027-04-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the daily sweep locks cases in id order', () => {
  it('waits on the lower case before it locks a higher held case', async () => {
    const outcome = await runWhileApplicationLocked(
      handle.db,
      low,
      () => w.sweepInOwnTransaction('2027-10-13'),
      (tx: Tx) =>
        tx
          .select({ id: applications.id })
          .from(applications)
          .where(eq(applications.id, high))
          .for('update', { skipLocked: true }),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result.fired).toHaveLength(1)
    expect((await w.holdRows(high)).map((h) => h.releasedOn)).toEqual(['2027-10-09'])
    expect((await w.clockOf(low, XX_HM.answer)).status).toBe('lapsed')
  })
})
