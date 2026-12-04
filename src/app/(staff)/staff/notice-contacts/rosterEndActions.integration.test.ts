import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { associationRosters } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { upsertAssociation } from '@/features/rosters/associations'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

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

const { endRosterEntryAction } = await import('./rosterEndActions')

let handle: TestDb
let world: BoardWorld

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupBoardWorld(handle.db)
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

async function association(): Promise<string> {
  const saved = await upsertAssociation(
    handle.db,
    world.staff,
    {
      parcelId: world.parcelId,
      associationName: 'Heron Landing Condominium',
      officers: [{ name: 'Dana Whitcomb', title: 'President', mailingAddress: 'PO Box 105' }],
      asOf: '2026-01-10' as CivilDate,
    },
    signal,
  )
  if (!saved.ok) throw new Error(saved.error)
  const row = await handle.db.query.associationRosters.findFirst()
  return row?.id ?? ''
}

async function endedOn(entryId: string) {
  const [row] = await handle.db
    .select({ endedOn: associationRosters.endedOn })
    .from(associationRosters)
    .where(eq(associationRosters.id, entryId))
  return row?.endedOn ?? null
}

const signal = new AbortController().signal

describe('ending a condo association from Notice contacts', () => {
  it('rejects a kind that cannot be ended this way beside the choice and writes nothing', async () => {
    const entryId = await association()
    state.actor = world.staff
    const result = await endRosterEntryAction(
      form({ kind: 'restriction', entryId, endedOn: '2026-03-01' }),
    )
    expect(result).toEqual({
      ok: false,
      error: 'Choose what to end.',
      fieldErrors: { kind: 'Choose what to end.' },
    })
    expect(await endedOn(entryId)).toBeNull()
  })
})
