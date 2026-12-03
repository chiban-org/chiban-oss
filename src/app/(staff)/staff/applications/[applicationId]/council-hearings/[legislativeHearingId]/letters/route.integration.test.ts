import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { scheduleLegislativeHearing } from '@/features/mapAmendments/legislativeHearing'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const state = vi.hoisted((): { db: unknown; actor: Actor | null } => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const { GET } = await import('./route')

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let councilHearingId: string

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const council = await scheduleLegislativeHearing(
    handle.db,
    world.staff,
    {
      applicationId: app,
      hearingOn: '2027-05-06' as CivilDate,
      startsAtMinute: 1110,
      location: 'Council Chamber',
    },
    signal,
  )
  if (!council.ok) throw new Error(JSON.stringify(council.error))
  councilHearingId = council.value.legislativeHearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function open(applicationId: string, legislativeHearingId: string): Promise<Response> {
  state.actor = world.staff
  return await GET(new Request('http://localhost/x', { headers: { accept: 'text/html' } }), {
    params: Promise.resolve({ applicationId, legislativeHearingId }),
  })
}

describe('the council hearing notice letters page', () => {
  it('prints the letters once a hearing notice template is published', async () => {
    await saveAndPublish(handle.db, world.admin, 'template', 'hearing-notice', {
      key: 'hearing-notice',
      label: 'Hearing notice',
      kind: 'hearing_notice',
      body: '{{notice.recipientName}}\n\n{{notice.recipientAddress}}',
    })
    const response = await open(app, councilHearingId)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
  })

  it('names the missing template like the commission hearing letters do', async () => {
    const response = await open(app, councilHearingId)
    expect(response.status).toBe(409)
    expect(await response.text()).toContain('Settings, Permits, Templates')
  })

  it('finds no council hearing under another application', async () =>
    expect((await open(randomUUID(), councilHearingId)).status).toBe(404))
})
