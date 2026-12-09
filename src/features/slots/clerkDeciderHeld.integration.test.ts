import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_PARTY_SLOTS, XX_PRIVATE_REVIEW, XX_PROVIDER_PERMIT } from '@/test/packs/xx/partySlots'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal

const TOWN_THEN_PROVIDER: StatePack = {
  ...XX_PARTY_SLOTS,
  manifest: {
    ...XX_PARTY_SLOTS.manifest,
    lifecycles: (XX_PARTY_SLOTS.manifest.lifecycles ?? []).map((l) =>
      l.key !== XX_PROVIDER_PERMIT
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'plan_review'
                ? { ...t, actors: ['town_clerk', 'official', XX_PRIVATE_REVIEW] }
                : t,
            ),
          },
    ),
  },
}

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

async function underReview(): Promise<CaseRef> {
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'PRV',
    appTypeBody({
      key: 'PRV',
      prefix: 'PRV',
      classification: XX_PROVIDER_PERMIT,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  stores.current = (await makeTestStore()).store
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), 'PRV')
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  await handle.db
    .update(applications)
    .set({ state: 'under_review', stateCategory: 'open' })
    .where(eq(applications.id, made.applicationId))
  return { kind: 'application', id: made.applicationId }
}

async function reservedReview(on: string, actor: 'town_clerk' | 'official') {
  const row = await loadCaseRow(handle.db, permit)
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: permit,
        transitionKey: 'plan_review',
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: on },
        effectiveOn: on as CivilDate,
        decidedBy: { kind: 'reserved', actor },
        recordedBy: world.staff,
      },
      signal,
      at(on),
    ),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, TOWN_THEN_PROVIDER)
  permit = await underReview()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function elected(): Promise<void> {
  expect(
    await submitPanelForm(
      handle.db,
      world.staff,
      permit,
      'elect_provider',
      {
        bound_on: '2027-03-05',
        party_name: 'R. Reviewer',
        party_license: 'PR-1001',
        licensed_through: '2028-01-01',
        party_email: 'provider@reviewers.example',
      },
      at('2027-03-05'),
    ),
  ).toMatchObject({ ok: true })
}

describe('a clerk move whose slot an elected private provider holds', () => {
  it('admits the clerk while no party holds the slot', async () =>
    expect(await reservedReview('2027-03-04', 'town_clerk')).toMatchObject({ ok: true }))

  it('refuses the clerk once the owner elects a private provider', async () => {
    await elected()
    expect(await reservedReview('2027-03-10', 'town_clerk')).toEqual({
      ok: false,
      error: 'forbidden',
    })
  })

  it('refuses a reserved official once the owner elects a private provider', async () => {
    await elected()
    expect(await reservedReview('2027-03-10', 'official')).toEqual({
      ok: false,
      error: 'forbidden',
    })
  })
})
