import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import { createApplication } from '@/features/applications/createApplication'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PROCEDURE_FACT, XX_TOWN_FACT_LIFECYCLES } from '@/test/packs/xx/townFactLifecycle'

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
    throw new Error(`NEXT_REDIRECT:${url}`)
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

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_FACT_LIFECYCLES)
  state.actor = world.admin
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function setTownFactThroughEditor(key: string, value: string) {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  f.set('kind', 'local_options')
  f.set('key', 'default')
  f.set('body', JSON.stringify({ key: 'default', values: {}, facts: { [key]: value } }))
  const result = await actions.publishAction(f)
  expect(result.ok).toBe(true)
}

async function createDraft(typeKey: string): Promise<string> {
  const made = await createApplication(
    handle.db,
    world.applicant,
    { projectId: world.projectId, applicationTypeKey: typeKey },
    signal,
    NOW,
  )
  if (!made.ok) throw new Error(`create failed: ${made.error}`)
  return made.value.applicationId
}

async function pinOf(id: string) {
  const [row] = await handle.db
    .select({
      lifecycleKey: applications.lifecycleKey,
      lifecycleVersion: applications.lifecycleVersion,
    })
    .from(applications)
    .where(eq(applications.id, id))
  return row
}

describe('lifecycle chosen by a town fact', () => {
  it('pins the city lifecycle in a town that runs the city procedure', async () => {
    await setTownFactThroughEditor(XX_PROCEDURE_FACT, 'city')
    expect(await pinOf(await createDraft('VAR'))).toEqual({
      lifecycleKey: 'xx.board_city',
      lifecycleVersion: 1,
    })
  })

  it('pins the default when the town has not set the fact', async () =>
    expect(await pinOf(await createDraft('VAR'))).toEqual({
      lifecycleKey: 'xx.board',
      lifecycleVersion: 1,
    }))

  it('keeps a case on its lifecycle after the town changes the fact', async () => {
    await setTownFactThroughEditor(XX_PROCEDURE_FACT, 'city')
    const app = await createDraft('VAR')
    await setTownFactThroughEditor(XX_PROCEDURE_FACT, 'county')
    expect(await pinOf(app)).toEqual({ lifecycleKey: 'xx.board_city', lifecycleVersion: 1 })
  })

  it('refuses a fact value that is not one of the choices', async () => {
    const f = new FormData()
    f.set('csrf_token', 'tok')
    f.set('kind', 'local_options')
    f.set('key', 'default')
    f.set(
      'body',
      JSON.stringify({ key: 'default', values: {}, facts: { [XX_PROCEDURE_FACT]: 'village' } }),
    )
    expect((await actions.publishAction(f)).ok).toBe(false)
  })
})
