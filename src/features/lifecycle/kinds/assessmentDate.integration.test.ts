import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { submitPanelForm } from '@/test/panelForm'

const resolved = vi.hoisted((): unknown[][] => [])
const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

vi.mock('@/features/config/resolveSetting', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/config/resolveSetting')>()
  return {
    ...real,
    resolveSettingVersion: (...args: Parameters<typeof real.resolveSettingVersion>) => {
      resolved.push(args)
      return real.resolveSettingVersion(...args)
    },
  }
})

let handle: TestDb
let world: AppLifecycleWorld

const COUNTER = 'XC'
const AT_INTAKE = 'XI'

beforeEach(async () => {
  resolved.length = 0
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db)
  const counter = {
    classification: 'xx.trade_permit',
    bindings: [],
    workflow: {
      substeps: [],
      closesOn: 'certificate_of_occupancy' as const,
      switches: { 'xx.direct_issue': true },
    },
  }
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    COUNTER,
    appTypeBody({ key: COUNTER, prefix: COUNTER, ...counter }),
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    AT_INTAKE,
    appTypeBody({ key: AT_INTAKE, prefix: AT_INTAKE, payTiming: 'at_intake', ...counter }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const feeDates = () => resolved.filter((args) => args[2] === 'fee_schedule').map((args) => args[4])

describe('the date a fee assessment resolves its schedule on', () => {
  it('assesses intake fees as of the filing date', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-04-01'), AT_INTAKE)
    resolved.length = 0
    await fileApplication(handle.db, world, made.applicationId, '2027-04-05')
    expect(feeDates()).toEqual(['2027-04-05'])
  })

  it('assesses direct issue fees as of the issue date', async () => {
    const made = await makeApplication(handle.db, world, {}, at('2027-04-01'), COUNTER)
    await fileApplication(handle.db, world, made.applicationId, '2027-04-05')
    resolved.length = 0
    const issued = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: made.applicationId },
      'issue_at_counter',
      { acted_on: '2027-04-20' },
      at('2027-04-22'),
    )
    expect(issued).toMatchObject({ ok: true })
    expect(feeDates()).toEqual(['2027-04-20'])
  })

  it('assesses decision fees as of the decision date', async () => {
    await publishParityType(handle.db, world)
    const made = await makeApplication(handle.db, world, {}, at('2027-04-01'), PARITY_TYPE)
    await fileApplication(handle.db, world, made.applicationId, '2027-04-05')
    const mover = applicationMover(handle.db, world)
    const id = made.applicationId
    const completed = await mover.move(id, world.staff, { purpose: 'complete' }, '2027-04-06')
    expect(completed).toMatchObject({ ok: true })
    resolved.length = 0
    const decided = await mover.move(
      id,
      world.staff,
      { purpose: 'decide', outcome: 'approved' },
      '2027-04-18',
    )
    expect(decided).toMatchObject({ ok: true })
    expect(feeDates()).toEqual(['2027-04-18'])
  })
})
