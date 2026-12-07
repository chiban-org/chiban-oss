import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { submitPanelForm } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const COUNTER_TYPE = 'XC'
const RECEIVED_ON = '2027-05-03'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    COUNTER_TYPE,
    appTypeBody({
      key: COUNTER_TYPE,
      prefix: COUNTER_TYPE,
      classification: 'xx.trade_permit',
      bindings: [],
      workflow: {
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        switches: { 'xx.direct_issue': true },
      },
    }),
  )
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filed(): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, {}, at(RECEIVED_ON), COUNTER_TYPE)
  await fileApplication(handle.db, world, made.applicationId, RECEIVED_ON)
  return { kind: 'application', id: made.applicationId }
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

const issueOn = (target: CaseRef, actedOn: string) =>
  submitPanelForm(
    handle.db,
    world.staff,
    target,
    'issue_at_counter',
    { acted_on: actedOn },
    at('2027-05-06'),
  )

describe('issuing a permit at the counter from the case panel', () => {
  it('refuses an issue date before the town received the application', async () => {
    const target = await filed()
    expect(await rowOf(target)).toMatchObject({ state: 'submitted', receivedDate: RECEIVED_ON })
    const sent = await issueOn(target, '2027-05-02')
    expect(sent).toMatchObject({ ok: false })
    expect(await rowOf(target)).toMatchObject({ state: 'submitted', issuedOn: null })
  })

  it('issues on the day the town received the application', async () => {
    const target = await filed()
    expect(await issueOn(target, RECEIVED_ON)).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'issued', issuedOn: RECEIVED_ON })
  })
})
