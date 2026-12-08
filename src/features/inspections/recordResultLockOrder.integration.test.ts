import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clocks, inspections } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type InspectionWorld,
  passingItems,
  RESULT_NOW,
  scheduledInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { runWhileApplicationLocked } from '@/test/lockOrder'
import { XX_COMMENCEMENT_KEY, XX_TRIGGER_CLOCKS } from '@/test/packs/xx/triggerVariants'
import {
  clockRows,
  issuedCommencementPermit,
  publishCommencementType,
} from '@/test/triggerClockFixtures'
import type { CivilDate } from '@/types/civilDate'
import { recordInspectionResult } from './recordResult'

const signal = new AbortController().signal
const ISSUED = '2027-06-20' as CivilDate
let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  setActivePackForTest(XX_TRIGGER_CLOCKS)
  await publishCommencementType(handle.db, w)
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('recording an inspection result takes the application lock first', () => {
  it('leaves the clock free for a holder of the application lock, as the expiry job takes them', async () => {
    const applicationId = await issuedCommencementPermit(handle.db, w, ISSUED)
    const inspectionId = await scheduledInspection(handle.db, w.inspector, applicationId, 'rough')
    const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, inspectionId))
    const items = await passingItems(handle.db, applicationId, 'rough')
    const outcome = await runWhileApplicationLocked(
      handle.db,
      applicationId,
      () =>
        recordInspectionResult(
          handle.db,
          w.inspector,
          { inspectionId, expectedRowVersion: row?.rowVersion ?? 0, result: 'passed', items },
          signal,
          { now: RESULT_NOW },
        ),
      (tx) =>
        tx
          .select({ id: clocks.id })
          .from(clocks)
          .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, XX_COMMENCEMENT_KEY)))
          .for('update', { skipLocked: true }),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result.ok).toBe(true)
    const commencement = (await clockRows(handle.db, applicationId)).find(
      (c) => c.ruleKey === XX_COMMENCEMENT_KEY,
    )
    expect(commencement).toMatchObject({ status: 'met', metOn: '2027-07-07' })
  })
})
