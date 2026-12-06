import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { applications } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { submitPanelForm } from '@/test/panelForm'
import { PlanActionForm, type PlanFormInput } from './planActionForm'

const signal = new AbortController().signal
const NOW = at('2027-03-10')

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishParityType(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function reviewCase(): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review', completedDate: '2027-03-03' },
    at('2027-03-01'),
    PARITY_TYPE,
  )
  return made.applicationId
}

async function markup(id: string): Promise<string> {
  const view = await getStaffApplicationView(handle.db, world.staff, id, NOW, signal)
  const panel = await loadCasePanel(
    handle.db,
    { kind: 'application', id },
    world.staff,
    signal,
    NOW,
  )
  const input = { view, caseSections: { panel } } as unknown as PlanFormInput
  return renderToStaticMarkup(
    <CsrfProvider token="t">
      <PlanActionForm action={{ kind: 'move', transitionKey: 'decide' }} input={input} primary />
    </CsrfProvider>,
  )
}

describe('the move form the work plan opens for a move of the pinned lifecycle', () => {
  it('is the panel form of that move', async () => {
    const html = await markup(await reviewCase())
    expect(html).toContain('name="transitionKey" value="decide"')
    expect(html).toContain('Record: Decide')
  })

  it('records the move when the person submits it', async () => {
    const id = await reviewCase()
    const result = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id },
      'decide',
      { outcome: 'approved' },
      NOW,
    )
    const [row] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, id))
    expect({ ok: result.ok, state: row?.state }).toEqual({ ok: true, state: 'decided' })
  })
})
