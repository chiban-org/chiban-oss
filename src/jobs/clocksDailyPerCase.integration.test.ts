import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import { appRef, type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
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
  await w.moveOn(low, 'mark_incomplete', '2027-04-11')
  await w.moveOn(low, 'start_answer', '2027-04-11')
  await w.moveOn(high, 'mark_incomplete', '2027-04-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const daily = (today: string) =>
  runJob(handle.db, clocksDailyJob, { today: today as CivilDate }, signal)

async function rowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from ${applications} where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

const movesOf = async (id: string) =>
  (await caseTransitionsFor(handle.db, appRef(id))).map((t) => t.transitionKey)

describe('the daily job sweeps each case in its own transaction', () => {
  it('commits the lower case before it waits for a higher one', async () => {
    const holder = await holdOpen(handle.db, (tx) =>
      tx.execute(sql`select id from ${applications} where id = ${high} for update`),
    )
    const job = daily('2027-10-13')
    const waited = await blockedOrSettled(handle.db, job)
    const lowReleased = (await w.holdRows(low)).map((h) => h.releasedOn)
    const lowFree = await rowIsFree(low)
    await holder.commit()
    expect(await job).toEqual({ ok: true, value: undefined })
    expect({ waited, lowReleased, lowFree }).toEqual({
      waited: 'blocked',
      lowReleased: ['2027-10-09'],
      lowFree: true,
    })
    expect((await w.holdRows(high)).map((h) => h.releasedOn)).toEqual(['2027-10-09'])
  })

  it('finds nothing left to do on the next run', async () => {
    expect(await daily('2027-10-13')).toEqual({ ok: true, value: undefined })
    const holds = [await w.holdRows(low), await w.holdRows(high)]
    const moves = [await movesOf(low), await movesOf(high)]
    expect(moves[0]).toContain('answer_lapses')
    expect(await daily('2027-10-14')).toEqual({ ok: true, value: undefined })
    expect([await w.holdRows(low), await w.holdRows(high)]).toEqual(holds)
    expect([await movesOf(low), await movesOf(high)]).toEqual(moves)
  })
})
