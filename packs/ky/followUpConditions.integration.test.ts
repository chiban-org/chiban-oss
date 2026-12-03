import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationConditions } from '@/db/schema'
import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { adopted, setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import { useSuiteClock } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupKyFollowUps(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('conditions in effect on a Kentucky map amendment', () => {
  it('shows none after an unconditional council adoption, whatever staff applied before the vote', async () => {
    const id = await adopted({ votedOn: d('2027-05-03') })
    await handle.db.insert(applicationConditions).values({
      applicationId: id,
      code: 'BUFFER',
      textSnapshot: 'Plant a buffer along the rear line.',
      blocksIssuance: false,
      changedBy: world.staff.userId,
    })
    expect((await loadFollowUpsPanel(handle.db, world.staff, id, signal))?.conditions).toEqual([])
  })
})
