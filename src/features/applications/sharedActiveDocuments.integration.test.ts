import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { setActivePackForTest } from '@/features/packs/registry'
import { missingDocumentsByApplication } from '@/features/portal/homeDocuments'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE, parityRunner } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { BLOWER_DOOR } from '@/test/documentItemFixtures'
import { XX_SUSPEND_IN_PLACE } from '@/test/packs/xx/suspendInPlace'
import { loadDocumentChecklist } from './documentChecklistView'
import { itemTarget } from './documentItemAccess'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let parity: ReturnType<typeof parityRunner>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SUSPEND_IN_PLACE)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    PARITY_TYPE,
    appTypeBody({
      key: PARITY_TYPE,
      prefix: PARITY_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision'],
      documents: [BLOWER_DOOR],
      workflow: {
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        reviewRequired: false,
      },
    }),
  )
  parity = parityRunner(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issuedPermit(): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), PARITY_TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  const mover = applicationMover(handle.db, world)
  const steps = [
    { purpose: 'complete', on: '2027-03-03' },
    { purpose: 'decide', outcome: 'approved', on: '2027-03-10' },
    { purpose: 'issue', on: '2027-03-12' },
  ] as const
  for (const { on, ...request } of steps) {
    const moved = await mover.move(made.applicationId, world.staff, request, on)
    if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(moved.error))
  }
  return made.applicationId
}

async function documentAccess(applicationId: string) {
  const target = await itemTarget(
    handle.db,
    world.applicant,
    { applicationId, itemKey: BLOWER_DOOR.key, role: 'applicant' },
    signal,
  )
  const checklist = await loadDocumentChecklist(handle.db, world.applicant, applicationId, signal)
  const home = await missingDocumentsByApplication(handle.db, [applicationId], signal)
  return {
    upload: target.ok ? 'open' : target.error,
    checklist: checklist?.stages.flatMap((s) => s.rows.map((r) => r.open)),
    home: home.get(applicationId) ?? [],
  }
}

describe('certificate documents where issuance and suspension enter one state', () => {
  it('stay open to the applicant on the permit just issued', async () => {
    const issued = await issuedPermit()
    expect(await documentAccess(issued)).toEqual({
      upload: 'open',
      checklist: [true],
      home: [BLOWER_DOOR.label],
    })
  })

  it('are closed to the applicant once the permit is suspended in that state', async () => {
    const suspended = await parity.runPinned('suspended with an inspection booked')
    expect(await documentAccess(suspended)).toEqual({
      upload: 'stage_closed',
      checklist: [false],
      home: [],
    })
  })
})
