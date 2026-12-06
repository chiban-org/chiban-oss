import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_GRAPH_AGREEMENT, XX_ROUTE_MOVE } from '@/test/packs/xx/graphAgreement'
import {
  XX_OPTIONAL_CLASSIFICATION_KEY,
  XX_OPTIONAL_TYPE_KEY,
  XX_SITE_VISIT_SKIPPABLE_SWITCH,
} from '@/test/packs/xx/optionalStateLifecycle'
import { postAction, submitPanelForm } from '@/test/panelForm'

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const actions = await import('@/app/(staff)/staff/settings/actions')

const signal = new AbortController().signal
const NOW = new Date('2027-03-01T15:00:00Z')

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_GRAPH_AGREEMENT)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publish(workflow: Record<string, unknown>) {
  const body = appTypeBody({
    key: XX_OPTIONAL_TYPE_KEY,
    prefix: 'OPT',
    classification: XX_OPTIONAL_CLASSIFICATION_KEY,
    bindings: [],
    workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes', ...workflow },
  })
  return await postAction(
    handle.db,
    world.admin,
    actions.publishAction,
    { kind: 'application_type', key: XX_OPTIONAL_TYPE_KEY, body: JSON.stringify(body) },
    NOW,
  )
}

async function submittedCase(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted' },
    NOW,
    XX_OPTIONAL_TYPE_KEY,
  )
  return { kind: 'application', id: made.applicationId }
}

describe('publish and the runner agree on the effective graph', () => {
  it('refuses to switch off a state whose bypass needs a switch condition that is off', async () => {
    expect(await publish({ optionalStates: { staff_review: false } })).toEqual({
      ok: false,
      error: 'This version cannot be put into use yet.',
      fieldErrors: {
        workflow: 'Staff review cannot be switched off: the state pack declares no way around it.',
      },
    })
  })

  it('neither offers nor records the outcome of a move that leads into a switched-off state', async () => {
    expect(
      (
        await publish({
          optionalStates: { site_visit: false },
          switches: { [XX_SITE_VISIT_SKIPPABLE_SWITCH]: true },
        })
      ).ok,
    ).toBe(true)
    const target = await submittedCase()
    const panel = await loadCasePanel(handle.db, target, world.staff, signal, NOW)
    const route = panel?.moves.find((m) => m.transitionKey === XX_ROUTE_MOVE)
    expect(route?.outcomes.map((o) => o.key)).toEqual(['review'])
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      XX_ROUTE_MOVE,
      { acted_on: '2027-03-01', outcome: 'visit' },
      NOW,
    )
    expect(sent.ok).toBe(false)
    expect(await loadCaseRow(handle.db, target)).toMatchObject({ state: 'submitted' })
  })
})
