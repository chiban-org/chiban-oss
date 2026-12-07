import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { postMoveForm, submitPanelForm } from '@/test/panelForm'
import { grant, staffWith } from '@/test/staffUsers'

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const STARTED = '2027-03-03'

let handle: TestDb
let world: PermitWorld
let boardClerk: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await grant(handle.db, 'inspector', 'board.record')
  boardClerk = await staffWith(handle.db, ['inspector'])
})
afterAll(async () => {
  await handle.drop()
})

async function filedBuilding(): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, {}, at(RECEIVED))
  await fileApplication(
    handle.db,
    world as unknown as AppLifecycleWorld,
    made.applicationId,
    RECEIVED,
  )
  return { kind: 'application', id: made.applicationId }
}

async function stateOf(ref: CaseRef) {
  const [row] = await handle.db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row?.state
}

async function offered(actor: Actor, ref: CaseRef): Promise<string[]> {
  const panel = await loadCasePanel(handle.db, ref, actor, signal, at(STARTED))
  return panel?.moves.map((m) => m.transitionKey) ?? []
}

describe('Start review on a New Hampshire building permit, as on core states', () => {
  it('is neither offered nor recorded for staff whose only authority is board.record', async () => {
    const permit = await filedBuilding()
    const moves = await offered(boardClerk, permit)
    expect(moves).not.toContain('complete')
    expect(moves).not.toContain('start_review')
    const [row] = await handle.db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, permit.id))
    const form = {
      ref: permit,
      transitionKey: 'start_review',
      rowVersion: row?.rowVersion ?? 0,
      values: { acted_on: STARTED },
      now: at(STARTED),
    }
    expect(await postMoveForm(handle.db, boardClerk, form)).toMatchObject({ ok: false })
    expect(await stateOf(permit)).toBe('submitted')
    expect(await postMoveForm(handle.db, world.admin, form)).toMatchObject({ ok: true })
    expect(await stateOf(permit)).toBe('under_review')
  })

  it('is recorded through the panel by staff who manage applications', async () => {
    const permit = await filedBuilding()
    const started = await submitPanelForm(
      handle.db,
      world.admin,
      permit,
      'start_review',
      {},
      at(STARTED),
    )
    expect(started).toMatchObject({ ok: true })
    expect(await stateOf(permit)).toBe('under_review')
  })
})
