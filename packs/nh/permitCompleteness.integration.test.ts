import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { markComplete } from '@/features/building/completeness'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const COMPLETED = '2027-03-03'

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

async function filedBuilding(): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, {}, at(RECEIVED))
  await fileApplication(
    handle.db,
    world as unknown as AppLifecycleWorld,
    made.applicationId,
    RECEIVED,
  )
  return { kind: 'application', id: made.applicationId }
}

async function permitOf(ref: CaseRef) {
  const [row] = await handle.db
    .select({ state: applications.state, completedDate: applications.completedDate })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row
}

async function decisionClockOf(ref: CaseRef) {
  return await handle.db
    .select({ status: clocks.status, startDate: clocks.startDate })
    .from(clocks)
    .where(and(clocksOfApplication(ref.id), eq(clocks.ruleKey, 'nh.bp.decision')))
}

function markedComplete(ref: CaseRef) {
  return markComplete(
    handle.db,
    world.staff,
    { applicationId: ref.id, completedDate: COMPLETED as CivilDate },
    signal,
    at(COMPLETED),
  )
}

describe('the completeness finding on a New Hampshire building permit, as on core states', () => {
  it('records the finding and starts the decision clock while the permit stays submitted', async () => {
    const permit = await filedBuilding()
    expect(await markedComplete(permit)).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toEqual({ state: 'submitted', completedDate: COMPLETED })
    expect(await decisionClockOf(permit)).toEqual([{ status: 'running', startDate: COMPLETED }])
  })

  it('records the finding through the panel form once', async () => {
    const permit = await filedBuilding()
    const recorded = await submitPanelForm(
      handle.db,
      world.staff,
      permit,
      'complete',
      { completed_on: COMPLETED },
      at(COMPLETED),
    )
    expect(recorded).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toEqual({ state: 'submitted', completedDate: COMPLETED })
    const again = await submitPanelForm(
      handle.db,
      world.staff,
      permit,
      'complete',
      { completed_on: '2027-03-04' },
      at('2027-03-04'),
    )
    expect(again).toMatchObject({ ok: false })
    expect(await permitOf(permit)).toEqual({ state: 'submitted', completedDate: COMPLETED })
  })

  it('starts review through the panel without a finding and starts no decision clock', async () => {
    const permit = await filedBuilding()
    const started = await submitPanelForm(
      handle.db,
      world.staff,
      permit,
      'start_review',
      {},
      at(COMPLETED),
    )
    expect(started).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toEqual({ state: 'under_review', completedDate: null })
    expect(await decisionClockOf(permit)).toEqual([])
  })

  it('records the finding on a permit already under review', async () => {
    const permit = await filedBuilding()
    await submitPanelForm(handle.db, world.staff, permit, 'start_review', {}, at(COMPLETED))
    expect(await markedComplete(permit)).toMatchObject({ ok: true })
    expect(await permitOf(permit)).toEqual({ state: 'under_review', completedDate: COMPLETED })
    expect(await decisionClockOf(permit)).toEqual([{ status: 'running', startDate: COMPLETED }])
  })
})
