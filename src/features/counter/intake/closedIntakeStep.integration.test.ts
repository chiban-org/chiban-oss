import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { currentTakeStep } from '@/features/counter/intake/intakeSteps'
import { loadCounterIntake } from '@/features/counter/intake/intakeView'
import { startCounterIntake } from '@/features/counter/intake/startIntake'
import { submitCounterIntake } from '@/features/counter/intake/submitIntake'
import { discardCounterIntake } from '@/features/counter/intake/unfinished'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveDraftValues } from '@/features/portal/drafts'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = at('2027-03-01')
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishParityType(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function taken(): Promise<string> {
  const started = await startCounterIntake(
    handle.db,
    world.staff,
    {
      parcelId: world.parcelId,
      applicationTypeKey: PARITY_TYPE,
      applicant: { name: 'Morgan Reyes' },
      now: NOW,
    },
    signal,
  )
  if (!started.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'start', { error: started.error })
  return started.value.applicationId
}

async function stepOf(applicationId: string) {
  const view = await loadCounterIntake(handle.db, applicationId, signal)
  if (view === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no intake', { applicationId })
  return currentTakeStep({
    state: view.state,
    stateCategory: view.stateCategory,
    enteredBy: view.enteredBy,
    filed: view.filed,
    payTiming: 'at_approval',
    dueCents: 0,
    requested: undefined,
  })
}

describe('reopening a closed counter intake', () => {
  it('shows the withdrawal screen for an intake the clerk discarded', async () => {
    const id = await taken()
    const discarded = await discardCounterIntake(
      handle.db,
      world.staff,
      { applicationId: id },
      signal,
    )
    expect(discarded.ok).toBe(true)
    expect(await stepOf(id)).toBe('withdrawn')
  })

  it('gives a permit that expired after issuance the normal record navigation', async () => {
    const id = await taken()
    await saveDraftValues(
      handle.db,
      world.staff,
      { applicationId: id, values: { classification: 'residential' } },
      signal,
    )
    const submitted = await submitCounterIntake(
      handle.db,
      world.staff,
      { applicationId: id, signedOnPaper: true, now: NOW },
      signal,
    )
    expect(submitted.ok).toBe(true)
    const mover = applicationMover(handle.db, world)
    const steps = [
      { actor: world.staff, purpose: 'complete', coreTarget: 'under_review', on: '2027-03-02' },
      { actor: world.staff, purpose: 'decide', coreTarget: 'decided', on: '2027-03-10' },
      { actor: world.staff, purpose: 'issue', coreTarget: 'issued', on: '2027-03-11' },
      { actor: SYSTEM_ACTOR, purpose: 'expire', coreTarget: 'expired', on: '2027-09-13' },
    ] as const
    for (const step of steps) {
      const moved = await mover.move(
        id,
        step.actor,
        {
          purpose: step.purpose,
          coreTarget: step.coreTarget,
          ...(step.purpose === 'decide' ? { outcome: 'approved' as const } : {}),
        },
        step.on,
      )
      expect(moved.ok ? 'moved' : moved.error, step.purpose).toBe('moved')
    }
    expect(await stepOf(id)).toBe('done')
  })
})
