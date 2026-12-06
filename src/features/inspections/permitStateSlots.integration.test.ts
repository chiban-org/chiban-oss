import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { parityRunner, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { slotsOf } from '@/test/inspectionSlots'

const BOOKED_STORIES = [
  'suspended with an inspection booked',
  'expired with an inspection booked',
  'closed with an inspection booked',
  'revoked with an inspection booked',
]

let handle: TestDb
let world: AppLifecycleWorld
let parity: ReturnType<typeof parityRunner>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishParityType(handle.db, world)
  parity = parityRunner(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an inspector slot booked on a permit', () => {
  it.each(BOOKED_STORIES)('is freed on core and runner permits after %s', async (story) => {
    const [core, pinned] = await parity.runBoth(story)
    const freed = [{ bookingStatus: 'none', freed: true }]
    expect([await slotsOf(handle.db, core), await slotsOf(handle.db, pinned)]).toEqual([
      freed,
      freed,
    ])
  })
})
