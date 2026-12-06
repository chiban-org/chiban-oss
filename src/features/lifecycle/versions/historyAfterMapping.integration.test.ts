import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { enteredBy, isSuspendedCase } from '@/features/lifecycle/entered'
import { loadPanelHistory } from '@/features/lifecycle/panel/panelHistory'
import { operativeDecisionOf } from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { RENAMED_SUSPENDED, XX_HISTORY_V1, XX_HISTORY_V1_V2 } from '@/test/mappedHistoryPack'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { applyLifecycleTransition } from './applyLifecycleTransition'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

async function moveOrFail(
  mover: ReturnType<typeof applicationMover>,
  ...args: Parameters<ReturnType<typeof applicationMover>['move']>
): Promise<void> {
  const moved = await mover.move(...args)
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(moved.error))
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_HISTORY_V1)
  await publishParityType(handle.db, world)
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), PARITY_TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  permit = { kind: 'application', id: made.applicationId }
  const mover = applicationMover(handle.db, world)
  const id = made.applicationId
  await moveOrFail(
    mover,
    id,
    world.staff,
    { purpose: 'complete', coreTarget: 'under_review' },
    '2027-03-03',
  )
  await moveOrFail(
    mover,
    id,
    world.staff,
    { purpose: 'decide', coreTarget: 'decided', outcome: 'approved' },
    '2027-03-10',
  )
  await moveOrFail(mover, id, world.staff, { purpose: 'issue', coreTarget: 'issued' }, '2027-03-12')
  await moveOrFail(
    mover,
    id,
    SYSTEM_ACTOR,
    { purpose: 'suspend', coreTarget: 'suspended' },
    '2027-03-20',
  )
  setActivePackForTest(XX_HISTORY_V1_V2)
  const applied = await applyLifecycleTransition(
    handle.db,
    SYSTEM_ACTOR,
    { id: `${XX_PERMIT_KEY}:1-2`, lifecycleKey: XX_PERMIT_KEY, fromVersion: 1, toVersion: 2 },
    signal,
  )
  if (!applied.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(applied.error))
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('history recorded before a lifecycle version mapping', () => {
  it('moves the suspended permit into the renamed state', async () => {
    const [row] = await handle.db
      .select({ state: applications.state, version: applications.lifecycleVersion })
      .from(applications)
      .where(eq(applications.id, permit.id))
    expect(row).toEqual({ state: RENAMED_SUSPENDED, version: 2 })
  })

  it('still reads the permit as suspended by the move that entered the renamed state', async () => {
    expect(await enteredBy(handle.db, permit)).toMatchObject({
      transitionKey: 'suspend',
      purpose: 'suspend',
    })
    expect(await isSuspendedCase(handle.db, permit)).toBe(true)
  })

  it('still finds the decision recorded under a transition key the new version renamed', async () => {
    const found = await operativeDecisionOf(handle.db, permit)
    expect(found?.move.outcome).toBe('approved')
    expect(found?.transition.purpose).toBe('decide')
  })

  it('labels each history line by the version it was recorded under', async () =>
    expect((await loadPanelHistory(handle.db, permit)).map((l) => l.text)).toContain(
      'Decide: Approved, March 10, 2027.',
    ))
})
