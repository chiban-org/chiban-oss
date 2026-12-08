import { and, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clockPauses, clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_INSTANCE_WINDOW } from '@/test/packs/xx/vocabulary/clockStarts'
import {
  withHeldInstanceClock,
  XX_HELD_INSTANCES_CASE,
} from '@/test/packs/xx/vocabulary/clockStartsHeld'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_HELD_INSTANCES_CASE)
  setActivePackForTest(withHeldInstanceClock(activePack()))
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

function move(key: string, on: string, entries: Record<string, string> = {}) {
  return submitPanelForm(handle.db, staff, ref, key, { acted_on: on, ...entries }, at(on))
}

async function windows() {
  const rows = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_INSTANCE_WINDOW)))
  return rows.map((c) => `${c.instanceKey ?? ''} ${c.status}`).sort()
}

async function pausedKeys() {
  const rows = await handle.db
    .select({ instanceKey: clocks.instanceKey })
    .from(clockPauses)
    .innerJoin(clocks, eq(clocks.id, clockPauses.clockId))
    .where(and(eq(clocks.caseId, ref.id), inArray(clocks.ruleKey, [XX_INSTANCE_WINDOW])))
  return rows.map((r) => r.instanceKey).sort()
}

describe('a new instance of a clock rule another instance of which is held', () => {
  it('starts the new instance paused and resumes both on release', async () => {
    expect(await move('open_permit', '2027-02-01', { permit: 'a' })).toMatchObject({ ok: true })
    expect(await move('pause_windows', '2027-02-05')).toMatchObject({ ok: true })
    expect(await move('open_permit', '2027-02-10', { permit: 'b' })).toMatchObject({ ok: true })
    expect(await windows()).toEqual(['a stopped', 'b stopped'])
    expect(await pausedKeys()).toEqual(['a', 'b'])
    expect(await move('resume_windows', '2027-02-20')).toMatchObject({ ok: true })
    expect(await windows()).toEqual(['a running', 'b running'])
  })

  it('does not start a held instance a second time', async () => {
    await move('open_permit', '2027-02-01', { permit: 'a' })
    await move('pause_windows', '2027-02-05')
    expect(await move('open_permit', '2027-02-10', { permit: 'a' })).toMatchObject({ ok: true })
    expect(await windows()).toEqual(['a stopped'])
  })
})
