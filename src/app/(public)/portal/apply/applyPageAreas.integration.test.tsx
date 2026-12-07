import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { assignParcelArea } from '@/features/areas/parcelAreas'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ } from '@/test/packs/xx/areas'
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
}))

const { default: ApplyPage } = await import('./page')

const signal = new AbortController().signal
let handle: TestDb
let world: AreaWorld

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAreaWorld(handle.db)
  const assigned = await assignParcelArea(
    handle.db,
    world.admin,
    { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom: '2026-01-01' as CivilDate },
    signal,
  )
  expect(assigned.ok).toBe(true)
  state.actor = world.applicant
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const render = async (parcel: string) =>
  renderToStaticMarkup(await ApplyPage({ searchParams: Promise.resolve({ parcel }) }))

describe('portal apply page in a town with jurisdiction areas', () => {
  it('offers only the types the parcel area takes', async () => {
    const html = await render(world.etjParcel)
    expect(html).toContain('PLAT')
    expect(html).toContain('ETJR')
    expect(html).not.toContain('Building permit')
  })

  it('offers every type on a parcel in the default area', async () =>
    expect(await render(world.plainParcel)).toContain('Building permit'))
})
