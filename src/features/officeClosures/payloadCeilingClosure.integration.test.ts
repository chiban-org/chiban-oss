import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks, officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  withAgreement,
  XX_AGREEMENT,
  XX_DA_PRODUCTION,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const SYSTEM = { kind: 'system', job: 'office-closure' } as const

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_AGREEMENT)
  setActivePackForTest(withAgreement(activePack()))
  staff = await staffActor(handle.db, 'staff')
  const opened = await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: '2027-01-04' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-01-04'),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not opened: ${opened.error}`)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function production() {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_DA_PRODUCTION)))
  return clock
}

async function closeOffice(days: string[]) {
  const before = await loadTownCalendar(handle.db, signal)
  for (const closedOn of days) {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn,
      reason: 'Storm',
      addedOn: '2027-01-05',
      addedBy: staff.userId,
    })
  }
  await handle.db.transaction(async (tx) => {
    const after = await loadTownCalendar(tx, signal)
    const today = '2027-01-20' as CivilDate
    await moveOpenClocks(tx, SYSTEM, { before, after }, today, signal, today)
  })
}

async function stateProduction(produceBy: string) {
  expect(
    await submitPanelForm(
      handle.db,
      staff,
      ref,
      'state_production',
      { acted_on: '2027-01-04', produce_by: produceBy },
      at('2027-01-04'),
    ),
  ).toMatchObject({ ok: true })
}

describe('a closure under a payload ceiling', () => {
  it('stops a capped clock at the stated date when the ceiling passes it', async () => {
    await stateProduction('2027-02-09')
    expect(await production()).toMatchObject({
      lengthUnit: 'business_days',
      currentDue: '2027-02-08',
    })
    await closeOffice(['2027-02-08', '2027-02-09'])
    expect((await production())?.currentDue).toBe('2027-02-09')
  })

  it('keeps a stated date further off than the moved ceiling', async () => {
    await stateProduction('2027-03-01')
    await closeOffice(['2027-02-08', '2027-02-09'])
    expect((await production())?.currentDue).toBe('2027-02-10')
  })

  it('does not pull back a capped clock already moved past the stated date', async () => {
    await stateProduction('2027-02-09')
    const before = await production()
    await handle.db
      .update(clocks)
      .set({ currentDue: '2027-02-15' })
      .where(eq(clocks.id, before?.id ?? ''))
    await closeOffice(['2027-02-15'])
    expect((await production())?.currentDue).toBe('2027-02-16')
  })
})
