import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { withRecordedEntry } from '@/features/applications/recordedEntry'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { applyLifecycleTransition } from '@/features/lifecycle/versions/applyLifecycleTransition'
import { setActivePackForTest } from '@/features/packs/registry'
import { listWorkQueue } from '@/features/queue/workQueue'
import { permitVolumeReport } from '@/features/reports/permitVolume'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import {
  SHARED_ENDING_V2,
  XX_SHARED_ENDING_V1,
  XX_SHARED_ENDING_V1_V2,
} from '@/test/packs/xx/sharedEndingVersions'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-04-01T16:00:00Z')

let handle: TestDb
let world: AppLifecycleWorld
let expired: string
let withdrawn: string

type Mover = ReturnType<typeof applicationMover>

async function moveOrFail(mover: Mover, ...args: Parameters<Mover['move']>): Promise<void> {
  const moved = await mover.move(...args)
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(moved.error))
}

async function filed(): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), PARITY_TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  return made.applicationId
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SHARED_ENDING_V1)
  await publishParityType(handle.db, world)
  const mover = applicationMover(handle.db, world)
  expired = await filed()
  await moveOrFail(mover, expired, world.staff, { purpose: 'complete' }, '2027-03-03')
  await moveOrFail(
    mover,
    expired,
    world.staff,
    { purpose: 'decide', outcome: 'approved' },
    '2027-03-10',
  )
  await moveOrFail(mover, expired, world.staff, { purpose: 'issue' }, '2027-03-12')
  await moveOrFail(mover, expired, SYSTEM_ACTOR, { purpose: 'expire' }, '2027-03-20')
  withdrawn = await filed()
  await moveOrFail(mover, withdrawn, world.staff, { purpose: 'withdraw' }, '2027-03-05')
  setActivePackForTest(XX_SHARED_ENDING_V1_V2)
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

async function queueOf(state: 'withdrawn' | 'expired'): Promise<string[]> {
  const page = await listWorkQueue(
    handle.db,
    world.staff,
    { filters: { states: [state] }, limit: 50 },
    signal,
    NOW,
  )
  return page.rows.map((r) => r.applicationId)
}

async function enteredOf(applicationId: string) {
  const [row] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return {
    state: row.state,
    entered: applicationStatusOf(await withRecordedEntry(handle.db, row)).entered,
  }
}

async function withdrawnInMarch(): Promise<number> {
  const range = { from: '2027-03-01' as CivilDate, to: '2027-03-31' as CivilDate }
  const result = await permitVolumeReport(handle.db, world.staff, range, signal)
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
  return result.value.reduce((sum, row) => sum + row.withdrawn, 0)
}

describe('a shared ending renamed by a lifecycle version change', () => {
  it('keeps the expired permit in the Expired queue, agreeing with its status', async () => {
    expect(await enteredOf(expired)).toEqual({ state: SHARED_ENDING_V2, entered: 'expire' })
    expect({ expired: await queueOf('expired'), withdrawn: await queueOf('withdrawn') }).toEqual({
      expired: [expired],
      withdrawn: [withdrawn],
    })
  })

  it('counts only the withdrawal as withdrawn in the permit volume report', async () =>
    expect(await withdrawnInMarch()).toBe(1))
})
