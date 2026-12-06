import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import {
  XX_OPTIONAL_CLASSIFICATION_KEY,
  XX_OPTIONAL_STATES,
  XX_OPTIONAL_TYPE_KEY,
} from '@/test/packs/xx/optionalStateLifecycle'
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

const NOW = at('2027-03-10')
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_OPTIONAL_STATES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_OPTIONAL_TYPE_KEY,
    appTypeBody({
      key: XX_OPTIONAL_TYPE_KEY,
      prefix: 'OPT',
      classification: XX_OPTIONAL_CLASSIFICATION_KEY,
      bindings: [],
      workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function doThisNow(id: string): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId: id }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    NOW,
  )
  return sectionOf(html, 'Do this now') ?? ''
}

describe('the work plan of a case type that keeps an optional state', () => {
  it('names a move the clerk can take instead of the bypass of a state that is on', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'submitted' },
      at('2027-03-02'),
      XX_OPTIONAL_TYPE_KEY,
    )
    const section = await doThisNow(made.applicationId)
    expect(section).not.toContain('Skip staff review')
    expect(section).toMatch(/<button[^>]*data-variant="default"[^>]*>[^<]+<\/button>/)
  })
})
