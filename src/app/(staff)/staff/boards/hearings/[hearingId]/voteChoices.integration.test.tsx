import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadActor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VOTE_CHOICES_PACK } from '@/test/packs/xx/vocabulary/votesChoicesPack'
import { heldHearing, setupVotesWorld, votesCase } from '@/test/packs/xx/vocabulary/votesWorld'

const state = vi.hoisted((): { db: unknown; actor: unknown } => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
  headers: () => Promise.resolve(new Headers()),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/staff/boards',
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))

const { default: HearingPage } = await import('./page')

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the hearing page decision form', () => {
  it('offers no majority and names the votes the decide move needs', async () => {
    handle = await makeTestDb()
    const world = await setupVotesWorld(handle.db, XX_VOTE_CHOICES_PACK)
    const hearingId = await heldHearing(world, await votesCase(world))
    state.db = handle.db
    state.actor = await loadActor(handle.db, world.staff.userId, new AbortController().signal)
    const html = renderToStaticMarkup(
      (await HearingPage({ params: Promise.resolve({ hearingId }) })) as never,
    )
    expect(html).toContain('value="no_majority">No majority</option>')
    expect(html).toContain('This vote needs 2 of every 3 members.')
  })
})
