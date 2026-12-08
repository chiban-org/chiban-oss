import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { listWorkQueue } from '@/features/queue/workQueue'
import { processingTimeReport } from '@/features/reports/processingTime'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, { starters: ['nh.starter.building'] })
})
afterEach(async () => {
  await handle.drop()
})

const DATED = {
  ruleKey: 'nh.bp.decision',
  ruleVersion: 1,
  packVersion: '1',
  startEvent: 'application_completed',
  startDate: '2027-04-01',
  lengthUnit: 'days',
  lengthValue: 30,
  countingMethod: 'stored',
  computedDue: '2027-05-01',
  currentDue: '2027-05-01',
  source: 'pack_rule',
} as const

const UNDATED = {
  ...DATED,
  lengthUnit: 'none',
  lengthValue: null,
  countingMethod: 'No fixed date.',
  computedDue: null,
  currentDue: null,
} as const

async function clockOn(
  applicationId: string,
  shape: typeof DATED | typeof UNDATED,
  extra: Partial<typeof clocks.$inferInsert> = {},
) {
  await handle.db
    .insert(clocks)
    .values({ ...shape, applicationId, caseKind: 'application', caseId: applicationId, ...extra })
}

describe('readers of a due with an undated clock among dated ones', () => {
  it('lists the undated application after every dated one in the queue', async () => {
    const undated = await makeApplication(handle.db, world, { state: 'under_review' })
    const dated = await makeApplication(handle.db, world, { state: 'under_review' })
    await clockOn(undated.applicationId, UNDATED)
    await clockOn(dated.applicationId, DATED)
    const queue = await listWorkQueue(
      handle.db,
      world.staff,
      { filters: {}, sort: { key: 'due', dir: 'asc' }, limit: 25 },
      signal,
      new Date('2027-04-02T16:00:00Z'),
    )
    const ids = queue.rows.map((r) => r.applicationId)
    expect(ids.indexOf(undated.applicationId)).toBeGreaterThan(ids.indexOf(dated.applicationId))
    expect(queue.rows.find((r) => r.applicationId === undated.applicationId)?.nextDue).toBeNull()
  })

  it('counts a met undated decision clock in neither processing time column', async () => {
    const app = await makeApplication(
      handle.db,
      world,
      {
        receivedDate: '2027-09-01',
        completedDate: '2027-09-02',
        decidedOn: '2027-10-02',
        issuedOn: '2027-10-03',
      },
      new Date('2027-09-02T15:00:00Z'),
      'BP',
    )
    await clockOn(app.applicationId, UNDATED, { status: 'met', metOn: '2027-10-02' })
    const result = await processingTimeReport(
      handle.db,
      world.staff,
      { from: d('2027-10-01'), to: d('2027-10-31') },
      signal,
    )
    if (!result.ok) throw new Error(result.error)
    expect(result.value[0]).toMatchObject({ decidedOnTime: 0, decidedLate: 0 })
  })
})
