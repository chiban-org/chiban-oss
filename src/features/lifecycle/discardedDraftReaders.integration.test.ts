import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { summarizeApplications } from '@/features/applications/recordSource'
import { loadBoardsView } from '@/features/boards/boardsView'
import { loadBoardPanel } from '@/features/boards/panelData'
import { currentTakeStep } from '@/features/counter/intake/intakeSteps'
import { loadCounterIntake } from '@/features/counter/intake/intakeView'
import { startCounterIntake } from '@/features/counter/intake/startIntake'
import { discardCounterIntake } from '@/features/counter/intake/unfinished'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, makeSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_SR_TYPE_KEY } from '@/test/packs/xx/lifecycle'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
const NOW = new Date('2027-03-04T16:00:00Z')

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

async function discardedOnline(): Promise<string> {
  const { applicationId } = await makeSiteReview(handle.db, world)
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const { deleteDraftAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/endingActions'
  )
  const sent = await postAction(
    handle.db,
    world.applicant,
    deleteDraftAction,
    { applicationId, expectedRowVersion: String(row?.rowVersion ?? 0) },
    NOW,
  )
  expect(sent).toMatchObject({ ok: true })
  return applicationId
}

describe('more readers of a draft discarded on a lifecycle without a withdrawn state', () => {
  it('loads the board panel, the boards page and the parcel record summary', async () => {
    const id = await discardedOnline()
    const panel = await loadBoardPanel(handle.db, world.staff, id, signal)
    const boards = await loadBoardsView(handle.db, world.staff, signal, NOW)
    const summary = await summarizeApplications(
      handle.db,
      [id],
      { kind: 'actor', actor: world.staff },
      signal,
    )
    expect({ panel: panel !== null, boards: boards !== null, summarized: summary.length }).toEqual({
      panel: true,
      boards: true,
      summarized: 1,
    })
  })

  it('shows the counter withdrawal screen for an intake the clerk discarded', async () => {
    const started = await startCounterIntake(
      handle.db,
      world.staff,
      {
        parcelId: world.parcelId,
        applicationTypeKey: XX_SR_TYPE_KEY,
        applicant: { name: 'Morgan Reyes' },
        now: NOW,
      },
      signal,
    )
    if (!started.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'start', { error: started.error })
    const id = started.value.applicationId
    expect(
      (await discardCounterIntake(handle.db, world.staff, { applicationId: id }, signal)).ok,
    ).toBe(true)
    const view = await loadCounterIntake(handle.db, id, signal)
    if (view === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no intake')
    expect(
      currentTakeStep({
        state: view.state,
        stateCategory: view.stateCategory,
        enteredBy: view.enteredBy,
        filed: view.filed,
        payTiming: 'at_approval',
        dueCents: 0,
        requested: undefined,
      }),
    ).toBe('withdrawn')
  })
})
