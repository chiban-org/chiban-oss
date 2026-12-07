import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { ensureProjectCase } from '@/features/projects/projectCases'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PROJECT_FINALITY } from '@/test/packs/xx/projectFinality'
import type { CivilDate } from '@/types/civilDate'

const state = vi.hoisted((): { db: unknown; actor: Actor | null } => ({ db: null, actor: null }))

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
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: CasePage } = await import('./[caseId]/page')

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let project: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAppLifecycleWorld(handle.db, XX_PROJECT_FINALITY)
  const opened = await handle.db.transaction((tx) =>
    ensureProjectCase(tx, world.projectId, '2027-04-01' as CivilDate, signal),
  )
  if (opened === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
  project = opened
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function render(actor: Actor): Promise<string> {
  state.actor = actor
  return renderToStaticMarkup(
    await CasePage({ params: Promise.resolve({ caseKind: project.kind, caseId: project.id }) }),
  )
}

describe('a project case on the generic case page', () => {
  it('shows the project case to staff who see every record', async () => {
    const html = await render(world.staff)
    expect(html).not.toContain('You do not have permission')
    expect(html).toContain('<h1')
  })

  it('refuses a reviewer assigned to nothing in the project', async () => {
    expect(await render(world.reviewer)).toContain('You do not have permission')
  })
})
