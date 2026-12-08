import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { importCutoverCsv } from '@/features/cutover/importCutover'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { buildingRow, type CutoverTestRow, cutoverCsv, electricalRow } from '@/test/cutoverRows'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = new Date('2027-06-01T16:00:00Z')
let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    starters: ['nh.starter.electrical', 'nh.starter.building'],
  })
})
afterAll(async () => {
  await handle.drop()
})

async function imported(row: CutoverTestRow) {
  const result = await importCutoverCsv(
    handle.db,
    world.staff,
    { bytes: cutoverCsv([row]), dryRun: false, now: NOW },
    signal,
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
  const [line] = result.value.rows
  const [app] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.number, line?.applicationNumber ?? ''))
  return { errors: line?.errors, app }
}

describe('the dates a cutover row carries onto a pinned New Hampshire permit', () => {
  it('keeps the decision date of an issued electrical row with no completed_date', async () => {
    const { errors, app } = await imported(electricalRow('D-1', { decided_on: '2027-02-08' }))
    expect(errors).toEqual([])
    expect(app).toMatchObject({ state: 'issued', decidedOn: '2027-02-08', issuedOn: '2027-02-10' })
  })

  it('imports a submitted building row with completed_date as submitted with its finding', async () => {
    const { errors, app } = await imported(buildingRow('D-2', { state: 'submitted' }))
    expect(errors).toEqual([])
    expect(app).toMatchObject({ state: 'submitted', completedDate: '2027-03-05' })
    const decision = await handle.db
      .select()
      .from(clocks)
      .where(clocksOfApplication(app?.id ?? ''))
    expect(decision.find((c) => c.ruleKey === 'nh.bp.decision')?.startDate).toBe('2027-03-05')
  })
})
