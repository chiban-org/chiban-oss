import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, decidedPermit, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filledButtons, sectionOf } from '@/test/htmlSections'
import { postAction } from '@/test/panelForm'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import('./page')

const VIEWED = '2027-04-20'
let handle: TestDb
let world: ByLawWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issuedPermit(): Promise<CaseRef> {
  const target = await decidedPermit(handle.db, world, '2027-03-02', '2027-03-10')
  const moved = await applicationMover(handle.db, world, '2027-03-12').move(
    target.id,
    world.staff,
    { purpose: 'issue', coreTarget: 'issued' },
    '2027-03-12',
  )
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, `issue: ${JSON.stringify(moved)}`)
  return target
}

async function doThisNow(target: CaseRef): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId: target.id }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    at(VIEWED),
  )
  return sectionOf(html, 'Do this now') ?? ''
}

describe('a pinned permit whose next step closes it', () => {
  it('holds the close in Do this now as a destructive button, not the filled one', async () => {
    const card = await doThisNow(await issuedPermit())
    expect(card).toContain('Close the permit')
    expect(card).toMatch(/data-variant="destructive"[^>]*>Close the permit</)
    expect(filledButtons(card)).toEqual([])
  })
})
