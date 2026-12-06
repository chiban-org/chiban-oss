import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedPermit, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await publishReviewlessPermit(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function post(action: 'recordAppealAction' | 'resolveAppealAction', fields: object) {
  const actions = await import('@/app/(staff)/staff/applications/[applicationId]/buildingActions')
  const day = Object.values(fields).find((v) => /^\d{4}-/.test(String(v))) as string
  return await postAction(handle.db, world.staff, actions[action], fields as never, at(day))
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

describe('an appeal that revokes a permit the filing did not suspend', () => {
  it('revokes the permit on the appellate decision, recorded by the engine', async () => {
    const permit = await issuedPermit(handle.db, world)
    const filed = await post('recordAppealAction', {
      applicationId: permit.id,
      filedOn: '2027-04-01',
      appellantName: 'Abutter Smith',
    })
    expect(filed).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toMatchObject({ state: 'issued' })
    const resolved = await post('resolveAppealAction', {
      applicationId: permit.id,
      resolvedOn: '2027-05-01',
      outcome: 'permit_revoked',
    })
    expect(resolved).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_on_appeal',
    })
    expect((await caseTransitionsFor(handle.db, permit)).at(-1)).toMatchObject({
      transitionKey: 'revoke',
      effectiveOn: '2027-05-01',
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
      recordedBy: null,
    })
    const running = await handle.db
      .select({ ruleKey: clocks.ruleKey })
      .from(clocks)
      .where(and(eq(clocks.caseId, permit.id), eq(clocks.status, 'running')))
    expect(running).toEqual([])
  })
})
