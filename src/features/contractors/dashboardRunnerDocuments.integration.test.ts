import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { SEPTIC } from '@/test/documentItemFixtures'
import { XX_DIRECT_ISSUE_SWITCH } from '@/test/packs/xx/permitLifecycle'
import { missingDocumentsFor } from './dashboardDocuments'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishType(key: string, directIssue: boolean): Promise<void> {
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    key,
    appTypeBody({
      key,
      prefix: key,
      classification: 'xx.trade_permit',
      bindings: ['xx.bp.decision'],
      documents: [SEPTIC],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'issuance',
        reviewRequired: false,
        switches: { [XX_DIRECT_ISSUE_SWITCH]: directIssue },
      },
    }),
  )
}

async function missingOn(typeKey: string, state: string): Promise<string[] | undefined> {
  const { applicationId } = await makeApplication(
    handle.db,
    world,
    { state },
    at('2027-03-12'),
    typeKey,
  )
  const rows = await handle.db.select().from(applications).where(eq(applications.id, applicationId))
  return (await missingDocumentsFor(handle.db, rows, signal)).get(applicationId)
}

describe('the contractor dashboard on a runner permit', () => {
  it('asks for no issuing document while counter issue is switched off', async () => {
    await publishType('RNO', false)
    expect(await missingOn('RNO', 'submitted')).toBeUndefined()
  })

  it('asks for the issuing document once counter issue is switched on', async () => {
    await publishType('RON', true)
    expect(await missingOn('RON', 'submitted')).toEqual(['State septic approval'])
  })

  it('asks for no issuing document because of a suspension edge on an issued permit', async () => {
    await publishType('RNO', false)
    expect(await missingOn('RNO', 'issued')).toBeUndefined()
  })
})

async function missingUnpinned(typeKey: string, state: string): Promise<string[] | undefined> {
  const { applicationId } = await makeApplication(
    handle.db,
    world,
    { state, lifecycleKey: null, lifecycleVersion: null },
    at('2027-03-12'),
    typeKey,
  )
  const rows = await handle.db.select().from(applications).where(eq(applications.id, applicationId))
  return (await missingDocumentsFor(handle.db, rows, signal)).get(applicationId)
}

describe('the contractor dashboard on an unpinned permit', () => {
  it('asks for the issuing document on a decided core permit, as core did', async () => {
    await publishType('UNP', false)
    expect(await missingUnpinned('UNP', 'decided')).toEqual(['State septic approval'])
  })

  it('asks for no issuing document on a core permit still under review', async () => {
    await publishType('UNP', false)
    expect(await missingUnpinned('UNP', 'under_review')).toBeUndefined()
  })
})
