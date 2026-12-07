import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { PARITY_TYPE, parityRunner } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { BLOWER_DOOR } from '@/test/documentItemFixtures'
import { itemTarget } from './documentItemAccess'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let parity: ReturnType<typeof parityRunner>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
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
        allowsDirectIssue: false,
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

const issuedPermit = async () =>
  (await makeApplication(handle.db, world, { state: 'issued' }, at('2027-03-12'), PARITY_TYPE))
    .applicationId

const applicantUpload = async (applicationId: string) => {
  const target = await itemTarget(
    handle.db,
    world.applicant,
    { applicationId, itemKey: BLOWER_DOOR.key, role: 'applicant' },
    signal,
  )
  return target.ok ? 'open' : target.error
}

describe('certificate documents on a suspended permit', () => {
  it('stay open to the applicant while the permit is issued', async () => {
    const pinned = await issuedPermit()
    expect(await applicantUpload(pinned)).toBe('open')
  })

  it('are closed to the applicant on a suspended permit', async () => {
    const pinned = await parity.runPinned('suspended with an inspection booked')
    expect(await applicantUpload(pinned)).toBe('stage_closed')
  })
})
