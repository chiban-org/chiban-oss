import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parcels } from '@/db/schema'
import { assignParcelArea } from '@/features/areas/parcelAreas'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { XX_AREAS, XX_CITY, XX_ETJ, XX_UNINCORPORATED } from '@/test/packs/xx/areas'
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
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { default: AreasPage } = await import('./page')

const signal = new AbortController().signal
let handle: TestDb
let world: AreaWorld

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAreaWorld(handle.db)
  await handle.db
    .update(parcels)
    .set({ siteAddress: '4 Quarry Ridge Road' })
    .where(eq(parcels.id, world.etjParcel))
  const assigned = await assignParcelArea(
    handle.db,
    world.admin,
    { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom: '2026-03-02' as CivilDate },
    signal,
  )
  expect(assigned.ok).toBe(true)
  state.actor = world.admin
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const render = async (q?: string) =>
  renderToStaticMarkup(
    await AreasPage({ searchParams: Promise.resolve(q === undefined ? {} : { q }) }),
  )

describe('jurisdiction areas page', () => {
  it('lists each parcel under its area with the day it joined', async () => {
    const html = await render()
    expect(html).toContain('Extraterritorial jurisdiction')
    expect(html).toContain('4 Quarry Ridge Road, parcel 009004000000, from')
    expect(html).toContain('Every parcel not listed under another area is in this one.')
  })

  it('shows the citation of each area that cites one, under its heading', async () => {
    const html = await render()
    const etj = html.slice(html.indexOf('<h2>Extraterritorial jurisdiction</h2>'))
    expect(etj.slice(0, etj.indexOf('</section>'))).toContain('Vellmora Plat Act 3')
    const city = html.slice(html.indexOf('<h2>City</h2>'))
    expect(city.slice(0, city.indexOf('</section>'))).not.toContain('Vellmora')
  })

  it('finds a parcel to move and names the area it is in now', async () =>
    expect(await render('Quarry Ridge')).toContain(
      '4 Quarry Ridge Road, parcel 009004000000: Extraterritorial jurisdiction',
    ))

  it('says so when state law draws no areas', async () => {
    setActivePackForTest(XX_PACK)
    try {
      expect(await render()).toContain('State law here draws no areas')
    } finally {
      setActivePackForTest(XX_AREAS)
    }
  })

  it('refuses staff who cannot change settings', async () => {
    state.actor = world.staff
    try {
      expect(await render()).not.toContain('Extraterritorial jurisdiction')
    } finally {
      state.actor = world.admin
    }
  })

  it('ticks the areas a parcel is already split into, so saving it again keeps them', async () => {
    const split = await assignParcelArea(
      handle.db,
      world.admin,
      {
        parcelId: world.etjParcel,
        areaKind: XX_ETJ,
        splitAreas: [XX_CITY],
        validFrom: '2026-06-01' as CivilDate,
      },
      signal,
    )
    expect(split.ok).toBe(true)
    const html = await render('Quarry Ridge')
    const box = (area: string) => {
      const inputs = html.match(/<input type="checkbox" name="splitAreas"[^>]*>/g) ?? []
      const found = inputs.find((i) => i.includes(`value="${area}"`))
      expect(found).toBeDefined()
      return found ?? ''
    }
    expect(box(XX_CITY)).toContain('checked')
    expect(box(XX_UNINCORPORATED)).not.toContain('checked')
  })
})
