import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { auditLog, clocks } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type ByLawWorld, filedPermit, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_AUTOMATIC_KEY } from '@/test/packs/xx/operationOfLaw'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: ByLawWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a refusal by operation of law', () => {
  it('writes the deemed refusal audit entry with the rule, due date and firing date', async () => {
    const silent = await filedPermit(handle.db, world, '2027-03-02')
    const [clock] = await handle.db
      .select({ currentDue: clocks.currentDue })
      .from(clocks)
      .where(and(eq(clocks.caseId, silent.id), eq(clocks.ruleKey, XX_AUTOMATIC_KEY)))
    await runJob(handle.db, clocksDailyJob, { today: '2027-03-24' as CivilDate }, signal)
    const rows = await handle.db
      .select({
        actorKind: auditLog.actorKind,
        entityType: auditLog.entityType,
        after: auditLog.after,
      })
      .from(auditLog)
      .where(
        and(eq(auditLog.entityId, silent.id), eq(auditLog.action, 'application.deemed_refusal')),
      )
    expect(clock?.currentDue).toBe('2027-03-23')
    expect(rows).toEqual([
      {
        actorKind: 'system',
        entityType: 'application',
        after: { ruleKey: XX_AUTOMATIC_KEY, dueOn: '2027-03-23', firedOn: '2027-03-24' },
      },
    ])
  })
})
