import { afterEach, beforeEach, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { type ByLawWorld, filedPermit, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb
let world: ByLawWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

it('selects the clocks a pinned case started and no clock of another case', async () => {
  const first = await filedPermit(handle.db, world, '2027-03-02')
  const second = await filedPermit(handle.db, world, '2027-03-03')
  const rows = await handle.db.select().from(clocks).where(clocksOfApplication(first.id))
  expect(rows.map((r) => [r.ruleKey, r.caseId])).toEqual([['xx.bp.decision', first.id]])
  expect(second.id).not.toBe(first.id)
})
