import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ORDERING_SLOTS } from '@/test/packs/xx/orderingSlots'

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
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { default: ReviewOrderPage } = await import('./page')

let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  const world = await setupAppLifecycleWorld(handle.db, XX_ORDERING_SLOTS)
  state.actor = world.admin
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the combined review order page', () => {
  it('offers each ordered pair of review kinds as a tick box the action reads', async () => {
    const html = renderToStaticMarkup(await ReviewOrderPage())
    expect(html).toContain(
      'Site plan review decides before Conditional use review (Combined review)',
    )
    const names = [...html.matchAll(/name="([^"]+)"/g)].map((m) => m[1] ?? '')
    expect(names).toEqual(
      expect.arrayContaining([
        'xx.review_order|xx.site_plan_review|xx.conditional_use_review',
        'xx.review_order|xx.conditional_use_review|xx.site_plan_review',
      ]),
    )
  })
})
