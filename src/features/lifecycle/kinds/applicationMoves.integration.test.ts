import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { submitPanelForm } from '@/test/panelForm'
import { type ApplicationMoveRequest, moveApplication } from './applicationMoves'

const signal = new AbortController().signal
const SYSTEM_ACTOR = { kind: 'system', job: 'clocks.daily' } as const

let handle: TestDb
let world: AppLifecycleWorld
let core: string
let pinned: string

const at = (day: string) => new Date(`${day}T16:00:00Z`)
const ref = (id: string) => ({ kind: 'application', id }) as const

async function rowOf(id: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  return row
}

const rowVersionOf = async (id: string) => (await rowOf(id))?.rowVersion ?? 0

async function movesOf(id: string) {
  return await caseTransitionsFor(handle.db, ref(id))
}

async function decidedCase(): Promise<string> {
  const made = await makeApplication(handle.db, world, { state: 'decided' }, at('2027-04-14'))
  return made.applicationId
}

function request(id: string, patch: Partial<ApplicationMoveRequest>, rowVersion: number) {
  return {
    applicationId: id,
    purpose: 'issue',
    expectedRowVersion: rowVersion,
    coreTarget: 'issued',
    ...patch,
  } satisfies ApplicationMoveRequest
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  core = await decidedCase()
  await handle.db
    .update(applications)
    .set({ lifecycleKey: null, lifecycleVersion: null })
    .where(eq(applications.id, core))
  pinned = await decidedCase()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function moveIn(
  id: string,
  actor: Parameters<typeof moveApplication>[1],
  patch: Partial<ApplicationMoveRequest>,
  day = '2027-04-15',
) {
  const rowVersion = await rowVersionOf(id)
  return await handle.db.transaction((tx) =>
    moveApplication(tx, actor, request(id, patch, rowVersion), signal, at(day)),
  )
}

async function caseRowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

function stateOf(result: Awaited<ReturnType<typeof moveIn>>): string | undefined {
  return result.ok ? result.value.state : undefined
}

describe('moveApplication', () => {
  it('issues a core case through transition()', async () => {
    const moved = await moveIn(core, world.staff, {})
    expect(stateOf(moved)).toBe('issued')
    expect(await movesOf(core)).toEqual([])
  })

  it('issues a pinned case through the runner', async () => {
    const moved = await moveIn(pinned, world.staff, {})
    expect(stateOf(moved)).toBe('issued')
    expect(await rowOf(pinned)).toMatchObject({ stateCategory: 'active' })
    expect(await movesOf(pinned)).toEqual([
      expect.objectContaining({ transitionKey: 'issue', effectiveOn: '2027-04-15' }),
    ])
  })

  it('refuses an engine-only purpose from a person', async () => {
    const moved = await moveIn(pinned, world.staff, { purpose: 'expire', coreTarget: 'expired' })
    expect(moved.ok ? null : moved.error).toBe('forbidden')
  })

  it('lets the system record an engine-only purpose', async () => {
    const moved = await moveIn(
      pinned,
      SYSTEM_ACTOR,
      { purpose: 'expire', coreTarget: 'expired' },
      '2027-09-13',
    )
    expect(stateOf(moved)).toBe('expired')
  })

  it('reports a purpose the lifecycle lacks', async () => {
    const moved = await moveIn(pinned, world.staff, { purpose: 'resume', coreTarget: 'issued' })
    expect(moved.ok ? null : moved.error).toBe('no_transition')
  })

  it('waits for an office closure edit before it locks the case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = moveIn(pinned, world.staff, {})
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(pinned)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('offers no person the engine-only moves of an issued permit', async () => {
    await moveIn(pinned, world.staff, {})
    const offered = await availableMoves(
      handle.db,
      ref(pinned),
      world.staff,
      signal,
      at('2027-04-16'),
    )
    expect(offered.map((m) => m.transitionKey)).toEqual(['close', 'revoke'])
  })

  it('records the issue through the panel form', async () => {
    const done = await submitPanelForm(
      handle.db,
      world.staff,
      ref(pinned),
      'issue',
      { acted_on: '2027-04-15' },
      at('2027-04-15'),
    )
    expect(done).toMatchObject({ ok: true })
    expect(await rowOf(pinned)).toMatchObject({ state: 'issued' })
  })
})
