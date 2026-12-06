import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_OPTIONAL_CLASSIFICATION_KEY,
  XX_OPTIONAL_STATES,
  XX_OPTIONAL_TYPE_KEY,
} from '@/test/packs/xx/optionalStateLifecycle'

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
  world = await setupAppLifecycleWorld(handle.db, XX_OPTIONAL_STATES)
  state.actor = world.admin
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function withWorkflow(workflow: Record<string, unknown>) {
  return appTypeBody({
    key: XX_OPTIONAL_TYPE_KEY,
    prefix: 'OPT',
    classification: XX_OPTIONAL_CLASSIFICATION_KEY,
    bindings: [],
    workflow: {
      allowsDirectIssue: false,
      substeps: [],
      closesOn: 'staff_closes',
      ...workflow,
    },
  })
}

async function publishResult(body: ReturnType<typeof withWorkflow>) {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  f.set('kind', 'application_type')
  f.set('key', XX_OPTIONAL_TYPE_KEY)
  f.set('body', JSON.stringify(body))
  return await actions.publishAction(f)
}

async function submitNewCase(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted' },
    NOW,
    XX_OPTIONAL_TYPE_KEY,
  )
  return { kind: 'application', id: made.applicationId }
}

async function moveKeysOf(ref: CaseRef): Promise<string[]> {
  return (await availableMoves(handle.db, ref, world.staff, signal, NOW)).map(
    (m) => m.transitionKey,
  )
}

describe('optional states on publish', () => {
  it('refuses to publish a type that switches off a state without a bypass', async () => {
    const result = await publishResult(withWorkflow({ optionalStates: { site_visit: false } }))
    expect(result).toEqual({
      ok: false,
      error: 'This version cannot be put into use yet.',
      fieldErrors: {
        workflow: 'Site visit cannot be switched off: the state pack declares no way around it.',
      },
    })
  })

  it('publishes a type that switches off a state with a bypass, and new cases skip it', async () => {
    expect(
      (await publishResult(withWorkflow({ optionalStates: { staff_review: false } }))).ok,
    ).toBe(true)
    const moves = await moveKeysOf(await submitNewCase())
    expect(moves).toEqual(expect.arrayContaining(['skip_staff_review']))
    expect(moves).not.toContain('to_staff_review')
  })

  it('offers the way in and not the bypass while the state is on', async () => {
    expect((await publishResult(withWorkflow({}))).ok).toBe(true)
    const moves = await moveKeysOf(await submitNewCase())
    expect(moves).toContain('to_staff_review')
    expect(moves).not.toContain('skip_staff_review')
  })

  it('keeps a case filed before the change on its pinned settings', async () => {
    expect((await publishResult(withWorkflow({}))).ok).toBe(true)
    const before = await submitNewCase()
    expect(
      (await publishResult(withWorkflow({ optionalStates: { staff_review: false } }))).ok,
    ).toBe(true)
    expect(await moveKeysOf(before)).toContain('to_staff_review')
  })

  it('shows the town name for a state on the case panel', async () => {
    expect(
      (await publishResult(withWorkflow({ localNames: { staff_review: 'Desk check' } }))).ok,
    ).toBe(true)
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'staff_review' },
      NOW,
      XX_OPTIONAL_TYPE_KEY,
    )
    const panel = await loadCasePanel(
      handle.db,
      { kind: 'application', id: made.applicationId },
      world.staff,
      signal,
      NOW,
    )
    expect(panel?.state).toMatchObject({ label: 'Staff review', localName: 'Desk check' })
  })
})
