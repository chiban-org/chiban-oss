import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { documents, legalHolds, projects } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { ObjectStore } from '@/features/storage/objectStore'
import { refuseField } from '@/server/formInput'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { makeTestStore } from '@/test/objectStore'
import { staffActor } from '@/test/parcels'
import { approvePublic } from '@/test/renditionFixtures'

interface MockState {
  db: unknown
  csrf: string | null
  actor: Actor | null
}

const state = vi.hoisted((): MockState => ({ db: null, csrf: 'tok', actor: null }))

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
        name === 'chiban_csrf' && state.csrf !== null ? { value: state.csrf } : undefined,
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

const actions = await import('./actions')

let handle: TestDb
let world: PermitWorld
let documentId = ''
let versionId = ''
let testStore: ObjectStore

function form(fields: Record<string, string>, token: string | null = 'tok'): FormData {
  const f = new FormData()
  if (token !== null) f.set('csrf_token', token)
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupPermitWorld(handle.db)
  const { store } = await makeTestStore()
  testStore = store
  const app = await makeApplication(handle.db, world)
  const uploaded = await uploadAs(
    handle.db,
    store,
    world.applicant,
    { kind: 'application', id: app.applicationId },
    pdfBytes('records'),
  )
  documentId = uploaded.documentId
  versionId = uploaded.versionId
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(() => {
  state.csrf = 'tok'
  state.actor = world.staff
})

describe('records actions', () => {
  it('staff can publish and set audiences; a reviewer cannot', async () => {
    await approvePublic(handle.db, world.staff, versionId, testStore)
    expect(await actions.setPublicAction(form({ documentId, isPublic: 'yes' }))).toMatchObject({
      ok: true,
    })
    const set = await actions.setAudiencesAction(
      (() => {
        const f = form({ documentId })
        f.append('audience', 'project_parties')
        f.append('audience', 'board')
        return f
      })(),
    )
    expect(set).toMatchObject({ ok: true })
    const [doc] = await handle.db.select().from(documents).where(eq(documents.id, documentId))
    expect(doc).toMatchObject({ isPublic: true, audiences: ['project_parties', 'board'] })
    state.actor = world.reviewer
    expect(await actions.setPublicAction(form({ documentId, isPublic: 'false' }))).toMatchObject({
      ok: false,
    })
    expect(await actions.setAudiencesAction(form({ documentId }))).toMatchObject({ ok: false })
  })

  it('placeHoldAction refuses a document that was already disposed of, by title or by id', async () => {
    state.actor = await staffActor(handle.db, 'records_custodian')
    const app = await makeApplication(handle.db, world)
    const gone = await uploadAs(
      handle.db,
      testStore,
      world.applicant,
      { kind: 'application', id: app.applicationId },
      pdfBytes('disposed letter'),
      { title: 'Disposed letter for the hold test' },
    )
    await handle.db
      .update(documents)
      .set({ disposedAt: new Date() })
      .where(eq(documents.id, gone.documentId))
    const reason = 'Litigation pending on site'
    for (const targetRef of ['Disposed letter for the hold test', gone.documentId]) {
      expect(
        await actions.placeHoldAction(form({ targetKind: 'document', targetRef, reason })),
      ).toEqual(
        refuseField(
          'targetRef',
          'That document was already disposed of, so there is nothing left to hold.',
        ),
      )
    }
    const held = await handle.db
      .select()
      .from(legalHolds)
      .where(eq(legalHolds.targetId, gone.documentId))
    expect(held).toEqual([])
  })
})
