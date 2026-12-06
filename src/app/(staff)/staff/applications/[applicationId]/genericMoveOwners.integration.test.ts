import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardTypeBody } from '@/test/boardFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_INTAKE_LIFECYCLES,
  XX_REVIEW_HEARING_KEY,
  XX_SITE_PLAN_KEY,
} from '@/test/packs/xx/intakeLifecycles'
import { postMoveForm, submitPanelForm } from '@/test/panelForm'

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

const NOW = at('2027-04-14')
const SITE_TYPE = 'SP'
const HEARING_TYPE = 'RH'
const CERTIFICATE_TYPE = 'CO'
const ORDINARY_TYPE = 'WD'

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
    SITE_TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, SITE_TYPE, SITE_TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    HEARING_TYPE,
    boardTypeBody(XX_REVIEW_HEARING_KEY, HEARING_TYPE, HEARING_TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    CERTIFICATE_TYPE,
    appTypeBody({
      key: CERTIFICATE_TYPE,
      prefix: CERTIFICATE_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', 'xx.bp.validity', 'xx.bp.completeness'],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        reviewRequired: false,
      },
    }),
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    ORDINARY_TYPE,
    appTypeBody({
      key: ORDINARY_TYPE,
      prefix: ORDINARY_TYPE,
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

async function freshCase(typeKey: string, state: string): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    {
      state,
      receivedDate: '2027-03-02',
      completedDate: state === 'submitted' ? null : '2027-03-03',
    },
    at('2027-03-02'),
    typeKey,
  )
  return { kind: 'application', id: made.applicationId }
}

async function postDirect(target: CaseRef, transitionKey: string, values: Record<string, unknown>) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return await postMoveForm(handle.db, world.staff, {
    ref: target,
    transitionKey,
    rowVersion: row?.rowVersion ?? 1,
    values,
    now: NOW,
  })
}

async function stateOf(target: CaseRef): Promise<string | undefined> {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row?.state
}

describe('the generic move action refuses a move an official action owns', () => {
  it('refuses a board decision and names the hearing', async () => {
    const target = await freshCase(SITE_TYPE, 'under_review')
    const sent = await postDirect(target, 'decide', {
      outcome: 'approved',
      voted_on: '2027-04-14',
      motion: 'Approve it.',
    })
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('board decision') })
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
    expect(await stateOf(target)).toBe('under_review')
  })

  it('refuses opening a hearing and names the hearings panel', async () => {
    const target = await freshCase(HEARING_TYPE, 'submitted')
    const sent = await postDirect(target, 'open_hearing', {
      hearing_id: '6f1c2a54-0d3e-4c1b-9a77-2b5d8e1f3a90',
      held_on: '2027-04-14',
    })
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('hearings panel') })
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
    expect(await stateOf(target)).toBe('submitted')
  })

  it('refuses closing a certificate type and names the certificate of occupancy', async () => {
    const target = await freshCase(CERTIFICATE_TYPE, 'issued')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'close',
      { acted_on: '2027-04-14' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('inspections panel') })
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
    expect(await stateOf(target)).toBe('issued')
  })

  it('still records an ordinary move', async () => {
    const target = await freshCase(ORDINARY_TYPE, 'under_review')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'withdraw',
      { acted_on: '2027-04-14' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await stateOf(target)).toBe('withdrawn')
  })
})
