import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { RECORDED_AT_REGISTRY } from '@/features/decisions/recordingEvent'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { HEARING_DATE } from '@/test/deliveryFixtures'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_VARIANCE_BUILDING_TYPE, XX_VARIANCE_GATE } from '@/test/packs/xx/varianceGate'
import { varianceSteps } from '@/test/varianceRelianceWorld'

let handle: TestDb
let world: BoardWorld
let steps: ReturnType<typeof varianceSteps>

beforeAll(() => {
  setActivePackForTest(XX_VARIANCE_GATE)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack: XX_VARIANCE_GATE,
    buildingType: XX_VARIANCE_BUILDING_TYPE,
    classificationKey: 'xx.board_variance',
  })
  steps = varianceSteps(handle.db, world)
})
afterEach(async () => {
  await handle.drop()
})

async function eventKeys(applicationId: string): Promise<string[]> {
  return (await caseEventsFor(handle.db, { kind: 'application', id: applicationId })).map(
    (e) => e.key,
  )
}

async function rowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('the event a variance writes when its certificate is recorded', () => {
  it('writes the recording once the certificate is recorded', async () => {
    const variance = await steps.approvedVariance()
    expect(await eventKeys(variance.applicationId)).not.toContain(RECORDED_AT_REGISTRY)
    expect(await steps.recordCertificate(variance)).toMatchObject({ ok: true })
    const recorded = await caseEventsFor(handle.db, {
      kind: 'application',
      id: variance.applicationId,
    })
    expect(recorded.filter((e) => e.key === RECORDED_AT_REGISTRY)).toEqual([
      expect.objectContaining({ effectiveOn: '2027-05-10' }),
    ])
  })

  it('waits for an office closure edit before it locks the variance', async () => {
    const variance = await steps.approvedVariance()
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = steps.recordCertificate(variance)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await rowIsFree(variance.applicationId)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
