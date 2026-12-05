import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { makeApplication, type PermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupTradeWorld, submittedTrade } from '@/test/ledgerFixtures'
import { staffActor } from '@/test/parcels'
import { setupPayments } from '@/test/paymentFixtures'

interface MockState {
  db: unknown
  actor: Actor | null
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/db/client', () => ({
  get db() {
    return state.db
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

const actions = {
  ...(await import('./actions')),
  ...(await import('./paymentActions')),
}
const { default: Page } = await import('./page')
const { GET: receiptGET } = await import('./receipts/[receiptId]/route')

let handle: TestDb
let world: PermitWorld
let tradeApplicationId = ''

function form(fields: Record<string, string | string[]>): FormData {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const v of value) f.append(key, v)
    else f.set(key, value)
  }
  return f
}

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = (await setupTradeWorld(handle.db)).world
  await setupPayments(handle.db, world.admin, 'simulated', 'sim_town')
  tradeApplicationId = (await submittedTrade(handle.db, world)).applicationId
})
afterAll(async () => {
  await handle.drop()
})

describe('portal application actions', () => {
  it('saveDraftAction reports field errors for bad values', async () => {
    state.actor = world.applicant
    const draft = await makeApplication(handle.db, world)
    const bad = await actions.saveDraftAction(
      form({ applicationId: draft.applicationId, classification: 'castle' }),
    )
    expect(bad).toMatchObject({
      ok: false,
      fieldErrors: { classification: 'Choose one of the listed options.' },
    })
  })

  it('the page shows a pay button with the card convenience fee', async () => {
    state.actor = world.applicant
    const html = renderToStaticMarkup(
      await Page({ params: Promise.resolve({ applicationId: tradeApplicationId }) }),
    )
    expect(html).toContain('Pay $46.35')
    expect(html).toContain('adds a $1.35 card convenience fee')
  })

  it('another applicant gets a 404 page', async () => {
    state.actor = await staffActor(handle.db, 'applicant')
    await expect(
      Page({ params: Promise.resolve({ applicationId: tradeApplicationId }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })
})

describe('portal receipt route', () => {
  it('receipt route for another applicant is 404 and the payer gets the pdf', async () => {
    state.actor = world.applicant
    const started = await actions.startPaymentAction(form({ applicationId: tradeApplicationId }))
    expect(started.ok).toBe(true)
    const { loadDevCheckout, resolveDevCheckout } = await import(
      '@/features/payments/simulatedCheckout'
    )
    const objectId = started.ok ? (started.redirectUrl.split('/').pop() ?? '') : ''
    const view = await loadDevCheckout(
      handle.db,
      objectId,
      { enabled: true, actor: world.applicant },
      new AbortController().signal,
    )
    expect(view).not.toBeNull()
    await resolveDevCheckout(handle.db, objectId, 'approve', new AbortController().signal, {
      enabled: true,
    })
    const paidPage = renderToStaticMarkup(
      await Page({ params: Promise.resolve({ applicationId: tradeApplicationId }) }),
    )
    const receiptId = /receipts\/([0-9a-f-]{36})/.exec(paidPage)?.[1] ?? ''
    expect(receiptId).not.toBe('')
    const call = (actor: Actor | null) => {
      state.actor = actor
      return receiptGET(new Request('https://alderpond.example/r'), {
        params: Promise.resolve({ applicationId: tradeApplicationId, receiptId }),
      })
    }
    const own = await call(world.applicant)
    expect(own.status).toBe(200)
    expect(own.headers.get('content-type')).toContain('application/pdf')
    expect((await call(await staffActor(handle.db, 'applicant'))).status).toBe(404)
    expect((await call(null)).status).toBe(404)
  })
})
