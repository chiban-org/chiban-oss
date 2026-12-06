import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_DIRECT_ISSUE_SWITCH } from '@/test/packs/xx/permitLifecycle'

interface MockState {
  db: unknown
  actor: Actor | null
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === 'chiban_csrf' ? { value: 'tok' } : undefined),
    }),
  headers: () =>
    Promise.resolve(
      new Headers({
        origin: 'https://alderpond.example',
        host: 'alderpond.example',
        'sec-fetch-site': 'same-origin',
      }),
    ),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const actions = await import('@/app/(staff)/staff/settings/actions')

const signal = new AbortController().signal
const NOW = new Date('2027-03-01T15:00:00Z')
const TYPE_KEY = 'CTR'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAppLifecycleWorld(handle.db)
  state.actor = world.admin
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function counterType(classification: string, bindings: string[]) {
  return appTypeBody({
    key: TYPE_KEY,
    prefix: TYPE_KEY,
    classification,
    bindings,
    workflow: {
      allowsDirectIssue: false,
      substeps: [],
      closesOn: 'staff_closes',
      switches: { [XX_DIRECT_ISSUE_SWITCH]: true },
    },
  })
}

async function publish(body: ReturnType<typeof counterType>) {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  f.set('kind', 'application_type')
  f.set('key', TYPE_KEY)
  f.set('body', JSON.stringify(body))
  return await actions.publishAction(f)
}

describe('the counter issue switch on publish', () => {
  it('refuses it for a kind of proceeding that cannot be issued directly', async () => {
    expect(await publish(counterType('xx.building_permit', ['xx.bp.decision']))).toEqual({
      ok: false,
      error: 'This version cannot be put into use yet.',
      fieldErrors: {
        workflow:
          'This kind of proceeding cannot be issued directly. It has to go through the board.',
      },
    })
  })

  it('publishes it for a kind that allows it, and the case offers the counter issue', async () => {
    expect((await publish(counterType('xx.trade_permit', []))).ok).toBe(true)
    const made = await makeApplication(handle.db, world, { state: 'submitted' }, NOW, TYPE_KEY)
    const moves = await availableMoves(
      handle.db,
      { kind: 'application', id: made.applicationId },
      world.staff,
      signal,
      NOW,
    )
    expect(moves.map((m) => m.transitionKey)).toContain('issue_at_counter')
  })
})
