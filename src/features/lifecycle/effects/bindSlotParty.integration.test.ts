import { desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { BIND_SLOT } from '@/features/lifecycle/effects/bindSlot'
import type { EffectContext } from '@/features/lifecycle/effects/types'
import { setActivePackForTest } from '@/features/packs/registry'
import { bindingsOfCase } from '@/features/slots/caseBindings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_PARTY_SLOTS,
  XX_PRIVATE_REVIEW,
  XX_PROVIDER_PERMIT,
  XX_SPECIAL_MAGISTRATE,
} from '@/test/packs/xx/partySlots'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const ON = '2027-03-10' as CivilDate

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef
let moveId: string

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_PARTY_SLOTS)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'PP',
    appTypeBody({
      key: 'PP',
      prefix: 'PP',
      classification: XX_PROVIDER_PERMIT,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), 'PP')
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  permit = { kind: 'application', id: made.applicationId }
  await handle.db
    .update(applications)
    .set({ state: 'under_review', stateCategory: 'open' })
    .where(eq(applications.id, made.applicationId))
  expect(
    await submitPanelForm(handle.db, world.staff, permit, 'plan_review', { acted_on: ON }, at(ON)),
  ).toMatchObject({ ok: true })
  const [move] = await handle.db
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(eq(caseTransitions.caseId, made.applicationId))
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  moveId = move?.id ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function bindWithPayload(payload: Record<string, unknown>, slot: string, source: string) {
  await handle.db.update(caseTransitions).set({ payload }).where(eq(caseTransitions.id, moveId))
  const ctx = {
    case: permit,
    transitionId: moveId,
    effectiveOn: ON,
    recordedBy: { kind: 'user', userId: world.staff.userId },
  } as unknown as EffectContext
  return await handle.db.transaction((tx) =>
    BIND_SLOT.apply(tx, ctx, { type: 'bind_slot', slot, source }),
  )
}

describe('the bind_slot effect without the party step', () => {
  it('refuses a move whose record names no party', async () => {
    expect(await bindWithPayload({ acted_on: ON }, XX_PRIVATE_REVIEW, 'party_election')).toEqual({
      ok: false,
      error: 'no_party',
    })
    expect(await bindingsOfCase(handle.db, permit)).toEqual([])
  })

  it('refuses an agreement the applicant and the town have not both consented to', async () => {
    const payload = { bound_on: ON, party_name: 'M. Magistrate', consents: 'applicant' }
    expect(await bindWithPayload(payload, XX_SPECIAL_MAGISTRATE, 'agreement')).toEqual({
      ok: false,
      error: 'no_party',
    })
    expect(await bindingsOfCase(handle.db, permit)).toEqual([])
  })

  it('binds a named party', async () => {
    const payload = { bound_on: ON, party_name: 'R. Reviewer' }
    expect(await bindWithPayload(payload, XX_PRIVATE_REVIEW, 'party_election')).toEqual({
      ok: true,
      value: undefined,
    })
    expect((await bindingsOfCase(handle.db, permit)).map((b) => b.party?.name)).toEqual([
      'R. Reviewer',
    ])
  })
})
