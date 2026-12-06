import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enteredBy, isSuspendedCase } from '@/features/lifecycle/entered'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { parityRunner, publishParityType, STORIES } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'

const ROW_FIELDS = [
  'state',
  'stateCategory',
  'substep',
  'decidedOn',
  'issuedOn',
  'closureReason',
  'completedDate',
] as const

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

const pickFields = (row: Awaited<ReturnType<typeof parity.rowOf>>) =>
  Object.fromEntries(ROW_FIELDS.map((f) => [f, row?.[f]]))

const ref = (id: string) => ({ kind: 'application', id }) as const
const PARITY_STORIES = Object.keys(STORIES)

describe('a pinned application moved through moveApplication', () => {
  it.each(PARITY_STORIES)('leaves the same application row after %s', async (story) => {
    const [core, pinned] = await parity.runBoth(story)
    expect(pickFields(await parity.rowOf(pinned))).toEqual(pickFields(await parity.rowOf(core)))
  })

  it.each(PARITY_STORIES)('leaves the same clocks after %s', async (story) => {
    const [core, pinned] = await parity.runBoth(story)
    expect(await parity.clockSummary(pinned)).toEqual(await parity.clockSummary(core))
  })

  it.each(
    PARITY_STORIES,
  )('queues the same notices, records the same series and the same audit actions after %s', async (story) => {
    const [core, pinned] = await parity.runBoth(story)
    expect(await parity.queuedEvents(pinned)).toEqual(await parity.queuedEvents(core))
    expect(await parity.recordEventKinds(pinned)).toEqual(await parity.recordEventKinds(core))
    expect(await parity.systemEventKinds(pinned)).toEqual(await parity.systemEventKinds(core))
    expect(await parity.auditActions(pinned)).toEqual(await parity.auditActions(core))
  })

  it('cancels open inspections with the suspension reason', async () => {
    const [, pinned] = await parity.runBoth('suspended with an inspection booked')
    expect(await parity.inspectionCancelReasons(pinned)).toEqual(['permit_suspended'])
  })

  it('cancels open inspections of an expired permit as expired', async () => {
    const [, pinned] = await parity.runBoth('expired with an inspection booked')
    expect(await parity.inspectionCancelReasons(pinned)).toEqual(['permit_expired'])
  })

  it('tells a suspended permit from an issued one by the move that entered the state', async () => {
    const [, pinned] = await parity.runBoth('suspended with an inspection booked')
    expect(await enteredBy(handle.db, ref(pinned))).toMatchObject({
      transitionKey: 'suspend',
      purpose: 'suspend',
    })
    expect(await isSuspendedCase(handle.db, ref(pinned))).toBe(true)
  })
})
