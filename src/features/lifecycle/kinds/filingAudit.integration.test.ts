import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { auditLog } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishParityType(handle.db, world)
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('filing an application', () => {
  it('writes the transition audit row into the filed state as the core engine did', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), PARITY_TYPE)
    await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
    const rows = await handle.db
      .select({ actorUserId: auditLog.actorUserId, before: auditLog.before, after: auditLog.after })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityId, made.applicationId),
          eq(auditLog.action, 'application.transition'),
        ),
      )
    expect(rows).toEqual([
      {
        actorUserId: world.applicant.userId,
        before: { state: 'draft', substep: null },
        after: { state: 'submitted' },
      },
    ])
  })
})
