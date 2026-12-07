import { ME_STARTERS } from '@packs/me/starters'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { sendIncompleteNotice } from '@/features/applications/incompleteNotice'
import { startClocksFor } from '@/features/clocks/startClocks'
import { adoptStarter } from '@/features/config/adoptStarter'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { ME_PACK } from './index'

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
const NOW = new Date('2027-03-04T17:00:00Z')
const RECEIVED = '2027-03-01' as CivilDate
const OFFER = 'Send an incomplete notice'
let handle: TestDb
let world: PermitWorld
let store: ObjectStore

async function submitted(typeKey: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: RECEIVED },
    NOW,
    typeKey,
  )
  await handle.db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'application_received', RECEIVED, signal),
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
    NOW,
  )
  return html
}

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(ME_PACK)
  for (const starter of ME_STARTERS) {
    const adopted = await adoptStarter(handle.db, world.admin, starter.id, signal)
    expect(adopted.ok ? 'ok' : adopted.error, starter.id).toBe('ok')
  }
  store = (await makeTestStore()).store
})
beforeEach(() => {
  setActivePackForTest(ME_PACK)
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('where the Maine incomplete notice is offered', () => {
  it('offers the notice on a submitted subsurface wastewater application', async () => {
    expect(await pageOf(await submitted('SSW'))).toContain(OFFER)
  })

  it('neither shows nor sends the notice on a building permit', async () => {
    const applicationId = await submitted('BP')
    expect(await pageOf(applicationId)).not.toContain(OFFER)
    const sent = await sendIncompleteNotice(
      handle.db,
      world.staff,
      { applicationId, reason: 'The plot plan is missing.' },
      { store, signal, now: NOW },
    )
    expect(sent).toEqual({ ok: false, error: 'not_applicable' })
  })
})
