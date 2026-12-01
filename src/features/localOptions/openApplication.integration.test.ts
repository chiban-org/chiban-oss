import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadApplicationContext } from '@/features/applications/context'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { provisionKindOpenFor } from '@/features/enforcement/provisionKindCutoff'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { setActivePackForTest } from '@/features/packs/registry'
import { listPortalTypes, startApplication } from '@/features/portal/drafts'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_LOCAL_OPTIONS } from '@/test/packs/xx/localOptions'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T17:00:00Z')
const XX_BP_TYPE = 'BP'
let handle: TestDb
let world: PermitWorld

async function submittedBuildingPermit(): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, NOW, XX_BP_TYPE)
  const done = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId: made.applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(appTypeBody().attestationText) },
    },
    signal,
    NOW,
  )
  expect(done).toMatchObject({ ok: true })
  return made.applicationId
}

async function context(applicationId: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  if (app === null) throw new Error('missing application')
  return app
}

beforeAll(async () => {
  setActivePackForTest(XX_PACK)
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    buildingType: { classification: 'xx.building_permit', bindings: ['xx.bp.decision'] },
  })
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'TR',
    appTypeBody({
      key: 'TR',
      label: 'Trade permit',
      prefix: 'TR',
      classification: 'xx.trade_permit',
      bindings: [],
      templateKeys: [],
    }),
  )
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a Vellmora town switches its local options with an application open', () => {
  it('keeps the open application as filed and closes new building permit intake', async () => {
    await publishLocalOptions(handle.db, world.admin, {
      'xx.permits_issued': true,
      'xx.code': 'xx.code.a',
    })
    const open = await submittedBuildingPermit()
    await publishLocalOptions(handle.db, world.admin, {
      'xx.permits_issued': false,
      'xx.code': 'xx.code.a',
    })
    expect(optionSnapshotOf(await context(open))).toEqual({
      'xx.permits_issued': true,
      'xx.code': 'xx.code.a',
    })
    const lone = world.applicant
    expect(
      await startApplication(
        handle.db,
        lone,
        { parcelId: world.parcelId, applicationTypeKey: XX_BP_TYPE },
        signal,
      ),
    ).toEqual({ ok: false, error: 'not_published' })
    const classifications = (await listPortalTypes(handle.db, signal)).map((t) => t.classification)
    expect(classifications).not.toContain('xx.building_permit')
    expect(classifications).toContain('xx.trade_permit')
    expect(await getStaffApplicationView(handle.db, world.staff, open, NOW, signal)).not.toBeNull()
  })

  it('keeps the chosen code on the open application when the town drops it', async () => {
    await publishLocalOptions(handle.db, world.admin, { 'xx.code': 'xx.code.b' })
    const open = await submittedBuildingPermit()
    await publishLocalOptions(handle.db, world.admin, { 'xx.code': null })
    const snapshot = optionSnapshotOf(await context(open))
    expect(snapshot['xx.code']).toBe('xx.code.b')
    expect(
      conditionHolds({ option: 'xx.code', in: ['xx.code.b'] }, snapshot, XX_LOCAL_OPTIONS),
    ).toBe(true)
  })

  it('refuses a building code finding on a case opened after the code was dropped', async () => {
    await publishLocalOptions(handle.db, world.admin, { 'xx.code': null })
    expect(await provisionKindOpenFor(handle.db, 'building_code', new Date(), signal)).toBe(false)
  })
})
