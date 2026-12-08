import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { recordedInstruments } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { viewableCasePanel } from '@/features/lifecycle/panel/viewableCasePanel'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_INSTRUMENT, XX_INSTRUMENT_PACK } from '@/test/packs/xx/vocabulary/instrumentKind'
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
  setActivePackForTest(XX_INSTRUMENT_PACK)
  const [row] = await handle.db
    .insert(recordedInstruments)
    .values({
      instrumentKind: 'lien',
      lifecycleKey: XX_INSTRUMENT.key,
      lifecycleVersion: XX_INSTRUMENT.version,
      state: PRE_FILING_STATE,
      stateCategory: 'intake',
    })
    .returning({ id: recordedInstruments.id })
  ref = { kind: 'recorded_instrument', id: row?.id ?? '' }
  staff = (await setupEnforcementWorld(handle.db)).staff
  const opened = await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: '2027-03-01' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-03-01'),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not opened: ${opened.error}`)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a recorded instrument as a case', () => {
  it('opens and moves on its declared lifecycle through the generic panel', async () => {
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'recorded' })
    expect(
      await submitPanelForm(
        handle.db,
        staff,
        ref,
        'release',
        { acted_on: '2027-04-01' },
        at('2027-04-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({
      state: 'released',
      stateCategory: 'closed_other',
    })
  })

  it('shows its panel to enforcement staff and refuses staff without full record access', async () => {
    expect(await viewableCasePanel(handle.db, ref, staff, signal)).toMatchObject({ ref })
    const reviewer = await staffActor(handle.db, 'reviewer')
    expect(await viewableCasePanel(handle.db, ref, reviewer, signal)).toBe('forbidden')
  })
})
