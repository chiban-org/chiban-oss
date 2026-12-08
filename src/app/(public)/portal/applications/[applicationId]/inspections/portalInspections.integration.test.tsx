import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { inspections, users } from '@/db/schema'
import { recordAppeal } from '@/features/appeals/appeals'
import type { Actor } from '@/features/auth/actor'
import { withState } from '@/test/caseStates'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  checklistIdFor,
  civil,
  type InspectionWorld,
  insertInspection,
  newIssuedPermit,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'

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
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('@/features/town/today', async (original) => ({
  ...(await original<typeof import('@/features/town/today')>()),
  townToday: () => Promise.resolve('2027-07-01'),
}))

const { default: Page } = await import('./page')

let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  w = await setupInspectionWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

async function render(applicationId: string, reinspect?: string): Promise<string> {
  return renderToStaticMarkup(
    await Page({
      params: Promise.resolve({ applicationId }),
      searchParams: Promise.resolve(reinspect === undefined ? {} : { reinspect }),
    }),
  )
}

describe('portal inspection requests', () => {
  it('the page lists your inspections first, then the types, with the contact filled in', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const html = await render(permit.applicationId)
    expect(html).toContain('Request an inspection')
    expect(html.indexOf('Your inspections')).toBeLessThan(html.indexOf('Request an inspection'))
    expect(html).not.toContain('Phone request hours')
    expect(html).toContain('Electrical rough inspection')
    expect(html).toContain('Electrical final inspection')
    const [me] = await handle.db
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, w.world.applicant.userId))
    expect(html).toContain(`value="${me?.name ?? 'missing'}"`)
  })

  it('reads a scheduled inspection whose day has passed as result pending', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    await insertInspection(handle.db, permit.applicationId, 'rough', {
      ...withState('inspection', 'scheduled'),
      scheduledDate: '2020-01-06',
      startMinute: 540,
    })
    const html = await render(permit.applicationId)
    expect(html).toContain('Result pending')
  })

  it('a type already requested or passed is not offered again', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    await insertInspection(handle.db, permit.applicationId, 'rough', {
      ...withState('inspection', 'passed'),
    })
    const html = await render(permit.applicationId)
    expect(html).toContain('Electrical final inspection')
    expect(html).not.toContain(
      `value="${await checklistIdFor(handle.db, permit.applicationId, 'rough')}"`,
    )
  })

  it('page for a suspended permit offers no request form', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'BP')
    await recordAppeal(
      handle.db,
      w.world.staff,
      {
        applicationId: permit.applicationId,
        filedOn: civil('2027-06-30'),
        appellantName: 'Neighbor',
      },
      new AbortController().signal,
      { now: new Date('2027-12-31T17:00:00Z') },
    )
    const html = await render(permit.applicationId)
    expect(html).toContain('Inspections are paused while this permit is under appeal.')
    expect(html).not.toContain('Request an inspection')
  })

  it('page for another applicant is not found', async () => {
    state.actor = w.stranger
    await expect(render(w.trade.applicationId)).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('page for a signed-out visitor sends them to sign in', async () => {
    state.actor = null
    await expect(render(w.trade.applicationId)).rejects.toThrow(
      `NEXT_REDIRECT:/sign-in?next=${encodeURIComponent(`/portal/applications/${w.trade.applicationId}/inspections`)}`,
    )
  })

  it('a failed inspection offers a reinspection request that links back to it', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const failed = await insertInspection(handle.db, permit.applicationId, 'rough', {
      ...withState('inspection', 'failed'),
      resultNotes: 'Secure the box',
    })
    const list = await render(permit.applicationId)
    expect(list).toContain(`reinspect=${failed}`)
    const form = await render(permit.applicationId, failed)
    expect(form).toContain('name="reinspectionOf"')
    expect(form).toContain(`value="${failed}"`)
    expect(form).not.toContain('Electrical final inspection')
  })

  it('a reinspect id from another permit is ignored', async () => {
    state.actor = w.world.applicant
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const other = await newIssuedPermit(handle.db, w, 'EL')
    const failed = await insertInspection(handle.db, other.applicationId, 'rough', {
      ...withState('inspection', 'failed'),
    })
    const form = await render(permit.applicationId, failed)
    expect(form).not.toContain('name="reinspectionOf"')
  })
})
