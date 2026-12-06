import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { postMoveForm, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const signal = new AbortController().signal
const ref = (id: string) => ({ kind: 'application', id }) as const
const STAFF_CLOSES = 'XS'

let handle: TestDb
let world: AppLifecycleWorld
let mover: ReturnType<typeof applicationMover>
let inspector: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  mover = applicationMover(handle.db, world)
  inspector = await staffActor(handle.db, 'inspector')
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    STAFF_CLOSES,
    appTypeBody({
      key: STAFF_CLOSES,
      prefix: STAFF_CLOSES,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision'],
      workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowOf(id: string) {
  const [row] = await handle.db
    .select({ state: applications.state, rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, id))
  return row
}

const stateOf = async (id: string) => (await rowOf(id))?.state

describe('the recorder rule by purpose in the panel', () => {
  it('lists Close to an inspector and records it through the form', async () => {
    const permit = await mover.made('issued', STAFF_CLOSES)
    const offered = await availableMoves(
      handle.db,
      ref(permit),
      inspector,
      signal,
      at('2027-05-04'),
    )
    expect(offered.map((m) => m.transitionKey)).toContain('close')
    const done = await submitPanelForm(
      handle.db,
      inspector,
      ref(permit),
      'close',
      { acted_on: '2027-05-04' },
      at('2027-05-04'),
    )
    expect(done).toMatchObject({ ok: true })
    expect(await stateOf(permit)).toBe('closed')
  })

  it('refuses a revocation posted without its entry point and offers none in the panel', async () => {
    const permit = await mover.made('issued', STAFF_CLOSES)
    const posted = await postMoveForm(handle.db, world.staff, {
      ref: ref(permit),
      transitionKey: 'revoke',
      rowVersion: (await rowOf(permit))?.rowVersion ?? 0,
      values: { acted_on: '2027-05-04' },
      now: at('2027-05-04'),
    })
    expect(posted).toMatchObject({ ok: false })
    expect(await stateOf(permit)).toBe('issued')
    const offered = await availableMoves(
      handle.db,
      ref(permit),
      world.staff,
      signal,
      at('2027-05-04'),
    )
    expect(offered.map((m) => m.transitionKey)).not.toContain('revoke')
  })
})
