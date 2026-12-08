// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { boardMemberships } from '@/db/schema'
import { loadActor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_CLASS_ONE, XX_SEATS_PACK } from '@/test/packs/xx/vocabulary/votesSeats'
import { seatMember, setupVotesWorld } from '@/test/packs/xx/vocabulary/votesWorld'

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
  usePathname: () => '/staff/boards/members',
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))

const { default: BoardMembersPage } = await import('./page')

let handle: TestDb

afterEach(async () => {
  cleanup()
  setActivePackForTest(null)
  await handle.drop()
})

describe('the board members page', () => {
  it('opens a member edit with the seat class and extraterritorial choice on file', async () => {
    handle = await makeTestDb()
    const world = await setupVotesWorld(handle.db, XX_SEATS_PACK)
    const membershipId = await seatMember(handle.db, world, 'Quinn Ward')
    await handle.db
      .update(boardMemberships)
      .set({ seatClass: XX_CLASS_ONE, extraterritorial: true })
      .where(eq(boardMemberships.id, membershipId))
    state.db = handle.db
    state.actor = await loadActor(handle.db, world.admin.userId, new AbortController().signal)
    render(
      <CsrfProvider token="t1">
        {await BoardMembersPage({ searchParams: Promise.resolve({ sort: 'name' }) })}
      </CsrfProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit Quinn Ward' }))
    const seatClass = screen.getByLabelText<HTMLSelectElement>(/^Seat class/)
    expect(seatClass.value).toBe(XX_CLASS_ONE)
    expect(screen.getByLabelText<HTMLSelectElement>(/^Extraterritorial member/).value).toBe('yes')
  })
})
