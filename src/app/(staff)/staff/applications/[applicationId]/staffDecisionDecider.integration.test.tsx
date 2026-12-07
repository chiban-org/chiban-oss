import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, caseTransitions } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { formsIn, routedSection } from '@/test/htmlForms'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { transitionAction } = await import('./actions')
const { staffDecisionAction } = await import('./caseMoveActions')
const { default: ApplicationPage } = await import('./page')

const signal = new AbortController().signal
const NOW = at('2027-04-14')
const TYPE = 'BI'
const NOT_A_HOLDER = '6f1c2a54-0d3e-4c1b-9a77-2b5d8e1f3a90'

let handle: TestDb
let world: AppLifecycleWorld
let colleague: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  colleague = await staffActor(handle.db, 'staff')
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      prefix: TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', 'xx.bp.validity', 'xx.bp.completeness'],
      workflow: {
        substeps: [],
        closesOn: 'issuance',
        reviewRequired: false,
      },
    }),
  )
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function underReview(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-03' },
    at('2027-03-02'),
    TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function pageOf(target: CaseRef): Promise<string> {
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
    NOW,
  )
  return html
}

async function deciderOptions(target: CaseRef): Promise<string[]> {
  const panel = await loadCasePanel(handle.db, target, world.staff, signal, NOW)
  return (
    panel?.moves
      .find((m) => m.transitionKey === 'decide')
      ?.deciders.flatMap((d) => (d.kind === 'person' ? [d.userId] : [])) ?? []
  )
}

async function approve(target: CaseRef, decidedBy: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return await postAction(
    handle.db,
    world.staff,
    transitionAction,
    {
      applicationId: target.id,
      to: 'decided',
      expectedRowVersion: String(row?.rowVersion ?? 1),
      decidedBy,
    },
    NOW,
  )
}

describe('the staff decision on the application page', () => {
  it('offers the decider picker with every holder of the decision', async () => {
    const target = await underReview()
    const options = await deciderOptions(target)
    expect(options.length).toBeGreaterThan(0)
    const form = (await pageOf(target)).split('data-form="staff_decision"')[1] ?? ''
    expect(options).toContain(colleague.userId)
    expect(form).toContain('name="decidedBy"')
    for (const userId of options) expect(form).toContain(`value="${userId}"`)
  })

  it('records the chosen decider on the approval', async () => {
    const target = await underReview()
    const chosen = colleague.userId
    expect(await approve(target, chosen)).toMatchObject({ ok: true })
    const rows = await handle.db
      .select({ decidedBy: caseTransitions.decidedBy })
      .from(caseTransitions)
      .where(eq(caseTransitions.caseId, target.id))
    expect(rows.at(-1)?.decidedBy).toEqual({ kind: 'person', userId: chosen })
  })

  it('refuses a decider who cannot decide', async () => {
    const target = await underReview()
    expect(await approve(target, NOT_A_HOLDER)).toMatchObject({
      ok: false,
      fieldErrors: { decidedBy: expect.any(String) },
    })
    const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
    expect(row?.state).toBe('under_review')
  })

  it('records the approval on the decision date entered in the form', async () => {
    const target = await underReview()
    const forms = formsIn(routedSection(await pageOf(target), 'staff_decision'))
    expect(forms.map((f) => f.outcome)).toEqual(['approved', 'denied'])
    const { csrf_token: _, ...approval } = forms[0] ?? {}
    expect(approval).toMatchObject({ transitionKey: 'decide', acted_on: '2027-04-14' })
    const sent = await postAction(
      handle.db,
      world.staff,
      staffDecisionAction,
      { ...approval, acted_on: '2027-04-10' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
    expect(row).toMatchObject({ state: 'decided', decidedOn: '2027-04-10' })
  })
})
