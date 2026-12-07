import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { admissibleRange } from './dateRange'

const signal = new AbortController().signal
const RECEIVED_ON = '2027-05-03'

let handle: TestDb
let world: AppLifecycleWorld
let filed: CaseRef

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishParityType(handle.db, world)
  const made = await makeApplication(handle.db, world, {}, at(RECEIVED_ON), PARITY_TYPE)
  await fileApplication(handle.db, world, made.applicationId, RECEIVED_ON)
  filed = { kind: 'application', id: made.applicationId }
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the dates a move on a filed case may carry', () => {
  it('starts on the day the town received the application', async () => {
    expect(await admissibleRange(handle.db, filed, { now: at('2027-05-10'), signal })).toEqual({
      earliestOn: RECEIVED_ON,
      latestOn: '2027-05-10',
    })
  })

  it("never shuts out the town's current date, as core moves dated today never were", async () => {
    expect(await admissibleRange(handle.db, filed, { now: at('2027-04-01'), signal })).toEqual({
      earliestOn: '2027-04-01',
      latestOn: '2027-04-01',
    })
  })
})
