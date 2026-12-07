import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PLAT_SLOTS, XX_VERMONT_SLOTS } from '@/test/packs/xx/slots'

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

const { default: AuthorityPage } = await import('./page')

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function render(pack: StatePack): Promise<string> {
  handle = await makeTestDb()
  state.db = handle.db
  const world = await setupAppLifecycleWorld(handle.db, pack)
  state.actor = world.admin
  await handle.db.insert(boards).values([
    {
      kind: 'drb',
      boardFunction: 'legislative',
      name: 'Development Review Board',
      shortName: 'DRB',
    },
    {
      kind: 'conservation_commission',
      boardFunction: 'advisory',
      name: 'Conservation Commission',
      shortName: 'CC',
    },
  ])
  return renderToStaticMarkup(await AuthorityPage())
}

function namesIn(html: string): string[] {
  return [...html.matchAll(/name="([^"]+)"/g)].map((m) => m[1] ?? '')
}

describe('the deciding authorities page', () => {
  it('posts one row of fields per town slot, offering only the boards each slot allows', async () => {
    const html = await render(XX_VERMONT_SLOTS)
    expect(html).toContain('Site plan authority')
    expect(html).toContain('Appeals authority')
    expect(namesIn(html)).toEqual(
      expect.arrayContaining([
        'xx.site_plan_authority||board',
        'xx.site_plan_authority||bylawTitle',
        'xx.site_plan_authority||bylawAdoptedOn',
        'xx.appeals_authority||board',
      ]),
    )
    expect(html).toContain('Development Review Board')
    expect(html).not.toContain('Conservation Commission')
  })

  it('posts a row per area for a slot the town binds per area', async () => {
    const html = await render(XX_PLAT_SLOTS)
    expect(html).toContain('Plat approval authority, City limits')
    expect(namesIn(html)).toEqual(
      expect.arrayContaining(['xx.plat_authority|xx.city|board', 'xx.plat_authority|xx.etj|board']),
    )
  })
})
