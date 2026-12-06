import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  eventRows,
  type LifecycleWorld,
  makeSiteReview,
  openSiteReview,
  setupLifecycleWorld,
  submitAsApplicant,
} from '@/test/lifecycleFixtures'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'
import { openCase } from './openCase'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

const INTAKE_NEEDS_LIST = {
  ...BOARD_FEES,
  lines: BOARD_FEES.lines.map((line) =>
    line.due === 'at_intake'
      ? {
          ...line,
          expr: {
            op: 'per_unit',
            source: { kind: 'count_of', what: 'abutters_on_issued_list' },
            centsPerUnit: 1000,
          },
        }
      : line,
  ),
}

let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function stateOf(applicationId: string) {
  const [row] = await handle.db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row
}

describe('opening a case', () => {
  it('opens a submitted site review in its initial state and logs receipt', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'lodged', rowVersion: 2 })
    expect(await eventRows(handle.db, ref)).toEqual([['received', '2027-01-04', 'reserved']])
    expect(await clocksForCase(handle.db, ref)).toEqual([])
  })

  it('assesses the intake fee on opening', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    expect((await feeBalance(handle.db, ref.id, signal)).dueCents).toBe(10000)
  })

  it('opens nothing when the intake assessment fails', async () => {
    await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'board-fees', INTAKE_NEEDS_LIST)
    const { applicationId } = await makeSiteReview(handle.db, world)
    expect((await submitAsApplicant(handle.db, world, applicationId)).ok).toBe(false)
    const ref: CaseRef = { kind: 'application', id: applicationId }
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'draft', rowVersion: 1 })
    expect(await caseEventsFor(handle.db, ref)).toEqual([])
  })

  it('opens a building permit on the permit lifecycle', async () => {
    const { applicationId } = await makeApplication(handle.db, world)
    await submitAsApplicant(handle.db, world, applicationId)
    expect(await stateOf(applicationId)).toMatchObject({ state: 'submitted' })
    const events = await caseEventsFor(handle.db, { kind: 'application', id: applicationId })
    expect(events.map((e) => e.key)).toEqual(['received', 'application_received'])
  })

  it('refuses to open twice', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    expect(
      await handle.db.transaction((tx) =>
        openCase(
          tx,
          world.staff,
          { case: ref, onDate: d('2027-01-05'), expectedRowVersion: 2 },
          signal,
        ),
      ),
    ).toEqual(err('invalid_transition'))
  })
})
