import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import {
  XX_FAST_TRACK_KEY,
  XX_FAST_TRACK_TYPE_KEY,
  XX_PLAN_SWITCH_WHEN,
} from '@/test/packs/xx/planSwitchWhen'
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

const NOW = at('2027-03-10')
let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_PLAN_SWITCH_WHEN)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_FAST_TRACK_TYPE_KEY,
    appTypeBody({
      key: XX_FAST_TRACK_TYPE_KEY,
      prefix: XX_FAST_TRACK_TYPE_KEY,
      classification: XX_FAST_TRACK_KEY,
      bindings: [],
      workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
    }),
  )
})

afterAll(async () => {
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

describe('the work plan of a type whose switch rules out a shortcut', () => {
  it('names the route the type allows, not the shortcut its switch rules out', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'submitted' },
      at('2027-03-02'),
      XX_FAST_TRACK_TYPE_KEY,
    )
    const section = await doThisNow(made.applicationId)
    expect(section).not.toContain('fast track')
    expect(section).toMatch(/data-variant="default"[^>]*>Take up for review<\/button>/)
  })
})
