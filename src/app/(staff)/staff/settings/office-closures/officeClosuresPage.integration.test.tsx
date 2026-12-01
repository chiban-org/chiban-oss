import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { seedParcelWorld, staffActor } from '@/test/parcels'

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

const { default: OfficeClosuresPage } = await import('./page')

let handle: TestDb
let admin: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  state.actor = admin
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('office closures page', () => {
  it('says state law closes every holiday Chiban knows and lists no closures', async () => {
    const html = renderToStaticMarkup(await OfficeClosuresPage())
    expect(html).toContain('Office closures')
    expect(html).toContain('State law closes the office on every holiday Chiban knows.')
    expect(html).not.toContain('Remove the closure')
  })

  it('shows Lantern Day unobserved under the xx pack', async () => {
    setActivePackForTest(XX_PACK)
    try {
      const html = renderToStaticMarkup(await OfficeClosuresPage())
      expect(html).toContain('Lantern Day')
      expect(html).toContain('Observe Lantern Day')
      expect(html).toMatch(/role="checkbox"[^>]*aria-checked="false"/)
    } finally {
      setActivePackForTest(null)
    }
  })

  it('lists a closure with its date, reason and a Remove button', async () => {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-12-08',
      reason: 'Snow',
      addedOn: '2027-12-01',
      addedBy: admin.userId,
    })
    const html = renderToStaticMarkup(await OfficeClosuresPage())
    expect(html).toContain('December 8, 2027')
    expect(html).toContain('Snow')
    expect(html).toContain('Remove the closure on December 8, 2027')
    expect(html).toContain('Removing a closure does not bring back a day for deadlines')
  })

  it('shows the no-permission view to someone without config.edit', async () => {
    state.actor = await staffActor(handle.db, 'staff')
    try {
      const html = renderToStaticMarkup(await OfficeClosuresPage())
      expect(html).toContain('You do not have permission to change town settings.')
      expect(html).not.toContain('Remove the closure')
    } finally {
      state.actor = admin
    }
  })
})
