import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { MANDATORY_BP_BINDINGS } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'

const RECEIVED = '2027-03-01'
const COMPLETED = '2027-03-03'

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    buildingType: { bindings: [...MANDATORY_BP_BINDINGS, 'nh.pb.abutter_list_age'] },
  })
})
afterAll(async () => {
  await handle.drop()
})

describe('the completeness finding on a New Hampshire building permit bound to the abutter list age', () => {
  it('records the finding and starts the decision clock with no list issued, as on core states', async () => {
    const made = await makeApplication(handle.db, world, {}, at(RECEIVED))
    await fileApplication(
      handle.db,
      world as unknown as AppLifecycleWorld,
      made.applicationId,
      RECEIVED,
    )
    const { markCompleteAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/actions'
    )
    const marked = await postAction(
      handle.db,
      world.staff,
      markCompleteAction,
      { applicationId: made.applicationId, completedDate: COMPLETED },
      at(COMPLETED),
    )
    expect(marked).toMatchObject({ ok: true })
    const [permit] = await handle.db
      .select({ state: applications.state, completedDate: applications.completedDate })
      .from(applications)
      .where(eq(applications.id, made.applicationId))
    expect(permit).toEqual({ state: 'submitted', completedDate: COMPLETED })
    const decision = await handle.db
      .select({ status: clocks.status, startDate: clocks.startDate })
      .from(clocks)
      .where(and(clocksOfApplication(made.applicationId), eq(clocks.ruleKey, 'nh.bp.decision')))
    expect(decision).toEqual([{ status: 'running', startDate: COMPLETED }])
  })
})
