import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { recordCodeEdition } from '@/features/building/codeEdition'
import { markComplete } from '@/features/building/completeness'
import { recordRegionalImpactDetermination } from '@/features/building/regionalImpact'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { filledButtons, sectionOf } from '@/test/htmlSections'
import { postAction, submitPanelForm } from '@/test/panelForm'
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

const { default: ApplicationPage } = await import('./page')

const signal = new AbortController().signal
const RECEIVED = '2027-03-01'
const COMPLETED = '2027-03-03'
const VIEWED = '2027-03-05'

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

async function filedBuilding(): Promise<string> {
  const made = await makeApplication(handle.db, world, {}, at(RECEIVED))
  await fileApplication(
    handle.db,
    world as unknown as AppLifecycleWorld,
    made.applicationId,
    RECEIVED,
  )
  return made.applicationId
}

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
    at(VIEWED),
  )
  return html
}

describe('the work card of a New Hampshire building permit', () => {
  it('asks to mark a filed permit complete while the finding is not recorded', async () => {
    const id = await filedBuilding()
    const card = sectionOf(await pageOf(id), 'Do this now') ?? ''
    expect(card).toContain('Mark the application complete')
    expect(filledButtons(card)).toEqual(['Mark complete'])
  })

  it('names and offers Start the review once the permit is marked complete and nothing else is owed', async () => {
    const id = await filedBuilding()
    const marked = await markComplete(
      handle.db,
      world.staff,
      { applicationId: id, completedDate: COMPLETED as CivilDate },
      signal,
      at(COMPLETED),
    )
    expect(marked).toMatchObject({ ok: true })
    const edition = await recordCodeEdition(handle.db, world.staff, { applicationId: id }, signal)
    expect(edition).toMatchObject({ ok: true })
    const regional = await recordRegionalImpactDetermination(
      handle.db,
      world.staff,
      { applicationId: id, determination: 'no', determinedOn: COMPLETED as CivilDate },
      signal,
    )
    expect(regional).toMatchObject({ ok: true })
    const card = sectionOf(await pageOf(id), 'Do this now') ?? ''
    expect(card).not.toContain('Mark the application complete')
    expect(card).toContain('Start the review')
    expect(filledButtons(card)).toEqual(['Start the review'])
    const started = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id },
      'start_review',
      { acted_on: VIEWED },
      at(VIEWED),
    )
    expect(started).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, id))
    expect(row?.state).toBe('under_review')
  })
})
