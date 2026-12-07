import { inArray } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { summarizeApplications } from '@/features/applications/recordSource'
import { setActivePackForTest } from '@/features/packs/registry'
import { findRecords } from '@/features/search/findRecords'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { endedBy, SHARED_CLOSE_ENDINGS, SHARED_CLOSE_PACK } from '@/test/packs/xx/sharedClose'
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

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)

const signal = new AbortController().signal
const EXPECTED = ['neutral', 'failed', 'neutral']

let handle: TestDb
let world: LifecycleWorld
const ids = new Map<string, string>()

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, SHARED_CLOSE_PACK)
  for (const key of SHARED_CLOSE_ENDINGS) {
    ids.set(key, (await endedBy(handle.db, world, key)).id)
  }
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pageOf(applicationId: string): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    at('2027-03-10'),
  )
  return html
}

function chipIn(html: string): string | undefined {
  return html.match(/<h1>[^<]*<\/h1><span data-status="([a-z]+)"/)?.[1]
}

describe('the other readers of a case in a state several kinds of move enter', () => {
  it('renders the staff page with the chip of the recorded move', async () => {
    const chips: (string | undefined)[] = []
    for (const key of SHARED_CLOSE_ENDINGS) chips.push(chipIn(await pageOf(ids.get(key) ?? '')))
    expect(chips).toEqual(EXPECTED)
  })

  it('finds each case in global search and the parcel record with that chip', async () => {
    const rows = await handle.db
      .select({ id: applications.id, number: applications.number })
      .from(applications)
      .where(inArray(applications.id, [...ids.values()]))
    const searched = await findRecords(
      handle.db,
      world.staff,
      rows[0]?.number.slice(0, 3) ?? '',
      signal,
    )
    const group = searched.groups.find((g) => g.key === 'applications')
    const summaries = await summarizeApplications(
      handle.db,
      [...ids.values()],
      { kind: 'actor', actor: world.staff },
      signal,
    )
    const ordered = SHARED_CLOSE_ENDINGS.map((key) => ids.get(key))
    expect(ordered.map((id) => group?.rows.find((r) => r.key === id)?.chip?.status)).toEqual(
      EXPECTED,
    )
    expect(ordered.map((id) => summaries.find((s) => s.recordId === id)?.status.chip)).toEqual(
      EXPECTED,
    )
  })
})
