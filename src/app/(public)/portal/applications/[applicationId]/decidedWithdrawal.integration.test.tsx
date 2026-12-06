import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'
import { EndingActions } from './EndingPanel'

const signal = new AbortController().signal
const NOW = at('2027-03-09')

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function caseIn(state: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state, receivedDate: '2027-03-02', completedDate: '2027-03-03' },
    at('2027-03-02'),
    'BP',
  )
  return made.applicationId
}

async function endingHtml(applicationId: string): Promise<string> {
  const view = await getPortalApplicationView(
    handle.db,
    world.applicant,
    applicationId,
    signal,
    NOW,
  )
  if (!view.ok) return ''
  return renderToStaticMarkup(<EndingActions view={view.value} />)
}

async function stateOf(applicationId: string) {
  const [row] = await handle.db
    .select({ state: applications.state, rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row
}

describe('withdrawing a decided permit from the portal', () => {
  it('offers the withdrawal the lifecycle grants the applicant and records it', async () => {
    const applicationId = await caseIn('decided')
    expect(await endingHtml(applicationId)).toContain('Withdraw application')
    const { withdrawApplicationAction } = await import('./endingActions')
    const sent = await postAction(
      handle.db,
      world.applicant,
      withdrawApplicationAction,
      { applicationId, expectedRowVersion: String((await stateOf(applicationId))?.rowVersion) },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await stateOf(applicationId))?.state).toBe('withdrawn')
  })

  it('offers no withdrawal once the permit is issued', async () => {
    expect(await endingHtml(await caseIn('issued'))).toBe('')
  })
})
