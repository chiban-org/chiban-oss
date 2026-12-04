import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Role } from '@/constants/roles'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { staffActor } from '@/test/parcels'

const state = vi.hoisted((): { db: unknown; actor: unknown } => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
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

const { transitionAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/actions'
)

let handle: TestDb
let world: PermitWorld
const actors = new Map<Role, Actor>()

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupPermitWorld(handle.db)
  for (const role of ['admin', 'staff', 'finance', 'inspector'] as const) {
    actors.set(role, await staffActor(handle.db, role))
  }
})
afterAll(async () => {
  await handle.drop()
})

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

async function underReview(): Promise<{ applicationId: string; rowVersion: string }> {
  const { applicationId } = await makeApplication(handle.db, world, { state: 'under_review' })
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return { applicationId, rowVersion: String(row?.rowVersion ?? 0) }
}

async function withdrawAs(role: Role) {
  state.actor = actors.get(role)
  const app = await underReview()
  return await transitionAction(
    form({ applicationId: app.applicationId, to: 'withdrawn', expectedRowVersion: app.rowVersion }),
  )
}

describe('withdrawing', () => {
  it.each(['finance', 'inspector'] as const)('is refused to %s', async (role) => {
    expect(await withdrawAs(role)).toEqual({
      ok: false,
      error: 'You do not have permission to do this.',
    })
  })

  it.each(['staff', 'admin'] as const)('is open to %s', async (role) => {
    expect(await withdrawAs(role)).toEqual({ ok: true, message: 'Moved to withdrawn.' })
  })
})
