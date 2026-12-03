import { ME_PACK } from '@packs/me'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { visibleText } from '@/test/leaks'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

const state = vi.hoisted((): { db: unknown } => ({ db: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))

const { default: MeetingsPage } = await import('@/app/(public)/meetings/page')

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  await setupBoardWorld(handle.db, { pbMeetings: [] })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function secondAmendmentPage(): Promise<string> {
  const page = await MeetingsPage({ searchParams: Promise.resolve({ amendments: '2' }) })
  return visibleText(renderToStaticMarkup(page))
}

describe('the zoning map amendment pages of the public meetings page', () => {
  it('shows no amendment section or pager on page 2 in a New Hampshire town', async () => {
    const text = await secondAmendmentPage()
    expect(text).not.toContain('Zoning map amendments')
    expect(text).not.toContain('Newer amendments')
  })

  it('shows no amendment section or pager on page 2 in a Maine town', async () => {
    setActivePackForTest(ME_PACK)
    const text = await secondAmendmentPage()
    expect(text).not.toContain('Zoning map amendments')
    expect(text).not.toContain('Newer amendments')
  })

  it('keeps the pager on page 2 where the pack has a legislative body', async () => {
    setActivePackForTest(XX_MAP_AMENDMENT)
    expect(await secondAmendmentPage()).toContain('Newer amendments')
  })
})
