import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { abutterLists } from '@/db/schema'
import { generateList } from '@/features/abutters/lists'
import { resolveParcelId } from '@/features/parcels/resolveParcelId'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { LIST_NOW, type ListWorld, prepareListWorld } from '@/test/listFixtures'

interface MockState {
  db: unknown
  csrfCookie: string | null
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, csrfCookie: 'tok', actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === 'chiban_csrf' && state.csrfCookie !== null
          ? { value: state.csrfCookie }
          : undefined,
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

const actions = await import('@/app/(staff)/staff/abutters/actions')

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld
let lw: ListWorld
let listId = ''

function form(values: Record<string, string>, token: string | null = 'tok'): FormData {
  const data = new FormData()
  if (token !== null) data.set('csrf_token', token)
  for (const [key, value] of Object.entries(values)) data.set(key, value)
  return data
}

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupBoardWorld(handle.db)
  lw = await prepareListWorld(handle.db, world)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(async () => {
  state.csrfCookie = 'tok'
  state.actor = world.staff
  await handle.db
    .update(abutterLists)
    .set({ status: 'discarded' })
    .where(eq(abutterLists.status, 'draft'))
  const made = await generateList(
    handle.db,
    world.staff,
    { applicationId: lw.applicationId },
    signal,
    LIST_NOW,
  )
  listId = made.ok ? made.value.listId : ''
})

describe('abutter list actions', () => {
  it('an incomplete list is refused with the reasons in words', async () => {
    await handle.db.execute(
      (await import('drizzle-orm'))
        .sql`update parcels set mailing_address = null where id = ${lw.ids.SW}`,
    )
    const draft = await generateList(
      handle.db,
      world.staff,
      { applicationId: lw.applicationId },
      signal,
      LIST_NOW,
    )
    const result = await actions.issueListAction(
      form({ listId: draft.ok ? draft.value.listId : '' }),
    )
    expect(result).toMatchObject({ ok: false })
    expect(result.ok ? '' : result.error).toContain(
      'The parcel record has no mailing address for Wren, Isolde.',
    )
  })

  it('selecting a parcel by the record id the parcel picker submits adds it', async () => {
    const found = await resolveParcelId(handle.db, { value: '009012000000' }, signal)
    const result = await actions.selectParcelAction(
      form({
        listId,
        parcelRef: found.ok ? found.value.parcelId : '',
        crossing: 'stream',
        note: 'Across the brook',
      }),
    )
    expect(result.ok).toBe(true)
  })
})
