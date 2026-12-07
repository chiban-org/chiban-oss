import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { caseLinks } from '@/db/schema'
import { linkReliance, recordRelianceResolution } from '@/features/boards/exercise'
import { varianceGateDefinitions } from '@/features/decisions/recordingGate'
import { registerGate } from '@/features/gates/registry'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { HEARING_DATE } from '@/test/deliveryFixtures'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import {
  XX_RELIES_ON_VARIANCE,
  XX_VARIANCE_GATE,
  XX_VARIANCE_GATE_KEY,
} from '@/test/packs/xx/varianceGate'
import { varianceSteps } from '@/test/varianceRelianceWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld
let steps: ReturnType<typeof varianceSteps>

beforeAll(() => {
  setActivePackForTest(XX_VARIANCE_GATE)
  for (const gate of varianceGateDefinitions()) registerGate(gate)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack: XX_VARIANCE_GATE,
    classificationKey: 'xx.board_variance',
  })
  steps = varianceSteps(handle.db, world)
})
afterEach(async () => {
  await handle.drop()
})

async function planningApp(): Promise<string> {
  return (await makeApplication(handle.db, world, { state: 'decided' })).applicationId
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

function relyInOwnTransaction(planningId: string, varianceId: string) {
  return linkReliance(
    handle.db,
    world.staff,
    { varianceApplicationId: varianceId, planningApplicationId: planningId },
    signal,
  )
}

describe('variance reliance stored as a prerequisite case link', () => {
  it('stores the reliance as a case link and ends it on resolution', async () => {
    const variance = await steps.approvedVariance()
    const planning = await planningApp()
    expect(await steps.relyOn(planning, variance.applicationId)).toMatchObject({ ok: true })
    const resolved = await recordRelianceResolution(
      handle.db,
      world.staff,
      {
        varianceApplicationId: variance.applicationId,
        planningApplicationId: planning,
        resolvedOn: '2027-06-01' as CivilDate,
      },
      signal,
    )
    expect(resolved).toMatchObject({ ok: true })
    expect(await steps.linksOfKind(variance.applicationId, XX_RELIES_ON_VARIANCE)).toEqual([
      expect.objectContaining({ fromId: planning, endedOn: '2027-06-01' }),
    ])
  })

  it('refuses a reliance on or from an application that does not exist', async () => {
    const variance = (await steps.approvedVariance()).applicationId
    await expect(relyInOwnTransaction(randomUUID(), variance)).rejects.toThrow(
      'A linked case does not exist',
    )
    await expect(relyInOwnTransaction(await planningApp(), randomUUID())).rejects.toThrow(
      'A linked case does not exist',
    )
    expect(await handle.db.select().from(caseLinks)).toEqual([])
  })

  it('blocks while a relied variance is approved and unrecorded, naming it', async () => {
    const variance = await steps.approvedVariance()
    const planning = await planningApp()
    await steps.relyOn(planning, variance.applicationId)
    expect(await steps.gateResult(planning, XX_VARIANCE_GATE_KEY)).toEqual({
      status: 'blocked',
      reason: `Relies on ${await steps.numberOf(variance.applicationId)}, which is not valid until its certificate is recorded.`,
    })
  })

  it('passes once the certificate is recorded', async () => {
    const variance = await steps.approvedVariance()
    const planning = await planningApp()
    await steps.relyOn(planning, variance.applicationId)
    expect(await steps.recordCertificate(variance, '2027-04-22')).toMatchObject({ ok: true })
    expect(await steps.gateResult(planning, XX_VARIANCE_GATE_KEY)).toEqual({ status: 'pass' })
  })

  it('waits for an office closure edit before it locks the variance', async () => {
    const variance = await steps.approvedVariance()
    const planning = await planningApp()
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = relyInOwnTransaction(planning, variance.applicationId)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await rowIsFree(variance.applicationId)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('locks the two cases in id order, whichever side holds the lower id', async () => {
    const one = (await steps.approvedVariance()).applicationId
    const two = await planningApp()
    const [lower = '', higher = ''] = [one, two].sort()
    const seen: { waited: string; lowerFree: boolean }[] = []
    for (const [planning, variance] of [
      [lower, higher],
      [higher, lower],
    ] as const) {
      const held = await holdOpen(handle.db, (tx) =>
        tx.execute(sql`select id from applications where id = ${higher} for update`),
      )
      const running = relyInOwnTransaction(planning, variance)
      const waited = await blockedOrSettled(handle.db, running)
      const lowerFree = await rowIsFree(lower)
      await held.commit()
      expect(await running).toMatchObject({ ok: true })
      seen.push({ waited, lowerFree })
    }
    expect(seen).toEqual([
      { waited: 'blocked', lowerFree: false },
      { waited: 'blocked', lowerFree: false },
    ])
  })
})
