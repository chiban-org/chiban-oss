import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { submitPanelForm } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const ISSUING_TYPE = 'BI'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    ISSUING_TYPE,
    appTypeBody({
      key: ISSUING_TYPE,
      prefix: ISSUING_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', 'xx.bp.validity', 'xx.bp.completeness'],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'issuance',
        reviewRequired: false,
      },
    }),
  )
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decidedCase(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'decided', receivedDate: '2027-03-02', completedDate: '2027-03-03' },
    at('2027-03-02'),
    ISSUING_TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

describe('a backdated issuance on a type that closes on issuance', () => {
  it('records the close on the issuance date', async () => {
    const target = await decidedCase()
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'issue',
      { acted_on: '2027-04-10' },
      at('2027-04-14'),
    )
    expect(sent).toMatchObject({ ok: true })
    const moves = await caseTransitionsFor(handle.db, target)
    expect(moves.map((m) => [m.transitionKey, m.effectiveOn])).toEqual([
      ['issue', '2027-04-10'],
      ['close', '2027-04-10'],
    ])
  })
})
