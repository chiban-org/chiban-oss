import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, decidedPermit, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { suspendByMove } from '@/test/moveByTarget'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)

const NOTICE = 'Written decision notice'
const RECORD = 'then record it here'
const OWED = 'is not recorded'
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

async function step(target: CaseRef, purpose: 'issue' | 'suspend', on: string) {
  if (purpose === 'suspend') {
    await suspendByMove(handle.db, target.id, on as CivilDate)
    return
  }
  const moved = await applicationMover(handle.db, world, on).move(
    target.id,
    world.staff,
    { purpose },
    on,
  )
  if (!moved.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `${purpose}: ${JSON.stringify(moved.error)}`)
}

async function noticeSection(target: CaseRef, day: string): Promise<string> {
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
    at(day),
  )
  return sectionOf(html, NOTICE) ?? ''
}

describe('the decision notice of a pinned permit', () => {
  it('is owed on an issued permit with a recorded decision', async () => {
    const target = await decidedPermit(handle.db, world, '2027-03-02', '2027-03-10')
    await step(target, 'issue', '2027-03-12')
    const section = await noticeSection(target, '2027-04-20')
    expect(section).toContain(RECORD)
    expect(section).toContain(OWED)
  })

  it('is not owed on a suspended permit, as on a core case', async () => {
    const target = await decidedPermit(handle.db, world, '2027-03-02', '2027-03-10')
    await step(target, 'issue', '2027-03-12')
    await step(target, 'suspend', '2027-03-15')
    const section = await noticeSection(target, '2027-04-20')
    expect(section).toContain(NOTICE)
    expect(section).not.toContain(RECORD)
    expect(section).not.toContain(OWED)
  })
})
