import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  withNullOutcomeEvent,
  XX_NO_RULING_RECORDED,
  XX_NULL_OUTCOME,
} from '@/test/packs/xx/vocabulary/nullOutcome'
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
  ref = await insertFixtureCase(handle.db, XX_NULL_OUTCOME)
  setActivePackForTest(withNullOutcomeEvent(activePack()))
  staff = await staffActor(handle.db, 'staff')
  const opened = await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: '2027-01-15' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-01-15'),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not opened: ${opened.error}`)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function ruling(outcome: string, on: string) {
  return submitPanelForm(
    handle.db,
    staff,
    ref,
    'rule',
    { outcome, ruled_on: on, court: 'Vellmora Superior Court' },
    at(on),
  )
}

describe('a ruling whose outcome changes no state', () => {
  it('records the outcome and its events and leaves the case where it was', async () => {
    expect(await ruling('no_ruling', '2027-02-01')).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({
      state: 'before_court',
      stateCategory: 'open',
    })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'rule',
      outcome: 'no_ruling',
      toState: null,
    })
    const events = (await caseEventsFor(handle.db, ref)).map((e) => [e.key, e.effectiveOn])
    expect(events).toContainEqual([XX_NO_RULING_RECORDED, '2027-02-01'])
    expect(events.map(([key]) => key)).not.toContain('decided')
    const panel = await loadCasePanel(handle.db, ref, staff, signal, at('2027-02-02'))
    expect(panel?.moves.map((m) => m.transitionKey)).toContain('rule')
  })

  it('still moves the case on a mapped outcome afterwards', async () => {
    await ruling('no_ruling', '2027-02-01')
    expect(await ruling('granted', '2027-02-03')).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'granted' })
  })
})
