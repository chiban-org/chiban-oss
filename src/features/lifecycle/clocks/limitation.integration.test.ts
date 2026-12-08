import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  LIMITATION_CLOCK,
  withClockStartRules,
  withLimitation,
  XX_ENF_LIMITATION,
  XX_LIMITATION_CASE,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const RAN_OUT = 'The limitation period ran out on January 11, 2027.'

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_LIMITATION_CASE)
  setActivePackForTest(withLimitation(activePack()))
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

function move(key: string, entries: Record<string, string>) {
  return submitPanelForm(handle.db, staff, ref, key, entries, at(entries.acted_on ?? '2027-01-12'))
}

async function limitationClock() {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_ENF_LIMITATION)))
  return clock
}

describe('a limitation clock that bars a move', () => {
  it('starts from the recorded date and refuses the barred move once it has run out', async () => {
    expect(
      await move('record_violation', { acted_on: '2027-01-12', violation_on: '2012-01-10' }),
    ).toMatchObject({ ok: true })
    expect(await limitationClock()).toMatchObject({
      startDate: '2012-01-10',
      currentDue: '2027-01-11',
      rolledFrom: '2027-01-10',
    })
    const refused = await move('open_enforcement', { acted_on: '2027-01-12' })
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining(RAN_OUT) })
    const blocked = await blockedMoves(handle.db, ref, staff, signal, at('2027-01-12'))
    const barred = blocked.find((m) => m.transitionKey === 'open_enforcement')
    expect(barred?.reasons).toContain(RAN_OUT)
  })

  it('accepts the move while the limitation period runs', async () => {
    await move('record_violation', { acted_on: '2027-01-12', violation_on: '2012-03-10' })
    expect(await limitationClock()).toMatchObject({ currentDue: '2027-03-10' })
    expect(await move('open_enforcement', { acted_on: '2027-01-12' })).toMatchObject({ ok: true })
  })

  it('never bars the move it does not list', async () => {
    await move('record_violation', { acted_on: '2027-01-12', violation_on: '2012-01-10' })
    expect(await move('end', { acted_on: '2027-01-12' })).toMatchObject({ ok: true })
  })

  it('bars only the moves listed by the rule version the clock started under', async () => {
    await move('record_violation', { acted_on: '2027-01-12', violation_on: '2012-01-10' })
    expect(await limitationClock()).toMatchObject({ ruleVersion: 1 })
    const v2 = { ...LIMITATION_CLOCK, version: 2, bars: ['end'] }
    setActivePackForTest(withClockStartRules(activePack(), [v2], []))
    const blocked = await blockedMoves(handle.db, ref, staff, signal, at('2027-01-12'))
    expect(blocked.find((m) => m.transitionKey === 'open_enforcement')?.reasons).toContain(RAN_OUT)
    expect(blocked.find((m) => m.transitionKey === 'end')).toBeUndefined()
    expect(await move('end', { acted_on: '2027-01-12' })).toMatchObject({ ok: true })
  })
})
