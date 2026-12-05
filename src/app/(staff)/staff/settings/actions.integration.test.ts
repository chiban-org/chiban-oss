import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { configVersions } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { publishConfig } from '@/features/config/publish'
import { listKeysOfKind } from '@/features/config/settingsViews'
import { getPublished, listVersions } from '@/features/config/store'
import { refuseField } from '@/server/formInput'
import { appTypeBody, FORM_BODY } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'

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
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))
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

const actions = await import('@/app/(staff)/staff/settings/actions')
const starterActions = await import('@/app/(staff)/staff/settings/starterActions')

const signal = new AbortController().signal
let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  await seedParcelWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(() => {
  state.csrfCookie = 'tok'
})

function form(fields: Record<string, string>, token: string | null = 'tok'): FormData {
  const f = new FormData()
  if (token !== null) f.set('csrf_token', token)
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

const formBodyFields = (key: string) => ({
  kind: 'form',
  key,
  body: JSON.stringify({ ...FORM_BODY, key }),
})

describe('settings actions', () => {
  it('discarding a draft over a published version stays on the page', async () => {
    state.actor = await staffActor(handle.db, 'admin')
    await actions.publishAction(form(formBodyFields('discard-over')))
    await actions.saveDraftAction(form(formBodyFields('discard-over')))
    expect(await actions.discardDraftAction(form({ kind: 'form', key: 'discard-over' }))).toEqual({
      ok: true,
      message: 'Draft discarded.',
    })
    const versions = await listVersions(handle.db, 'form', 'discard-over', signal)
    expect(versions.map((v) => v.status)).toEqual(['published'])
  })

  it('publishing an application type missing a mandatory binding returns the error for the bindings field', async () => {
    state.actor = await staffActor(handle.db, 'admin')
    for (const [kind, key, body] of [['form', 'bp-form', FORM_BODY]] as const) {
      await actions.publishAction(form({ kind, key, body: JSON.stringify(body) }))
    }
    const weak = appTypeBody({
      bindings: ['nh.appeal.suspension'],
      formKey: 'bp-form',
      feeScheduleKey: 'x',
      conditionLibraryKey: 'y',
      templateKeys: [],
    })
    const result = await actions.publishAction(
      form({ kind: 'application_type', key: 'BP', body: JSON.stringify(weak) }),
    )
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: { bindings: expect.stringContaining('Building permit decision deadline') },
    })
  })

  it('an invalid body returns field errors and an unknown kind is refused', async () => {
    state.actor = await staffActor(handle.db, 'admin')
    const bad = await actions.saveDraftAction(
      form({
        kind: 'form',
        key: 'bad',
        body: JSON.stringify({ key: 'bad', label: 'x', fields: [] }),
      }),
    )
    expect(bad).toMatchObject({ ok: false, fieldErrors: { fields: expect.any(String) } })
    expect(
      await actions.saveDraftAction(form({ kind: 'nonsense', key: 'bad', body: '{}' })),
    ).toEqual(refuseField('kind', 'Choose a kind of setting.'))
  })

  it('adopting a starter publishes it once and says so on the second try', async () => {
    state.actor = await staffActor(handle.db, 'admin')
    expect(
      await starterActions.adoptStarterAction(form({ starterId: 'nh.starter.electrical' })),
    ).toMatchObject({ ok: true })
    expect(
      await starterActions.adoptStarterAction(form({ starterId: 'nh.starter.electrical' })),
    ).toMatchObject({ ok: false, error: expect.stringContaining('already') })
    state.actor = await staffActor(handle.db, 'staff')
    expect(
      await starterActions.adoptStarterAction(form({ starterId: 'nh.starter.plumbing' })),
    ).toMatchObject({ ok: false, error: expect.stringContaining('permission') })
  })

  it('starting a new item saves a skeleton draft and redirects to its editor', async () => {
    state.actor = await staffActor(handle.db, 'admin')
    await expect(
      actions.startDraftAction(form({ kind: 'template', key: 'my-letter' })),
    ).rejects.toThrow('NEXT_REDIRECT:/staff/settings/template/my-letter')
    expect((await listVersions(handle.db, 'template', 'my-letter', signal))[0]?.status).toBe(
      'draft',
    )
  })
  describe('config keys', () => {
    const BAD_KEY = 'Bad Key!'

    it.each([
      'saveDraftAction',
      'publishAction',
    ] as const)('%s refuses a key with spaces or punctuation and stores nothing', async (name) => {
      state.actor = await staffActor(handle.db, 'admin')
      const result = await actions[name](form(formBodyFields(BAD_KEY)))
      expect(result).toMatchObject({ ok: false, fieldErrors: { key: expect.any(String) } })
      expect(await listVersions(handle.db, 'form', BAD_KEY, signal)).toHaveLength(0)
    })

    it('startDraftAction refuses a bad key with a message about the key', async () => {
      state.actor = await staffActor(handle.db, 'admin')
      const result = await actions.startDraftAction(form({ kind: 'form', key: BAD_KEY }))
      expect(result).toMatchObject({ ok: false, fieldErrors: { key: expect.any(String) } })
      expect(await listVersions(handle.db, 'form', BAD_KEY, signal)).toHaveLength(0)
    })

    it('publishing a stored draft whose key is invalid is refused', async () => {
      state.actor = await staffActor(handle.db, 'admin')
      await handle.db.insert(configVersions).values({
        kind: 'form',
        key: BAD_KEY,
        version: 1,
        status: 'draft',
        body: { ...FORM_BODY, key: BAD_KEY },
        createdBy: (state.actor as Actor).userId,
      })
      const [row] = await listVersions(handle.db, 'form', BAD_KEY, signal)
      const published = await publishConfig(handle.db, state.actor as Actor, row?.id ?? '', signal)
      expect(published).toEqual({
        ok: false,
        error: {
          invalid: [
            {
              path: 'key',
              message:
                'Use letters, numbers, hyphens, underscores, and dots, starting with a letter or number.',
            },
          ],
        },
      })
    })
  })
})
