import { and, eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, documents } from '@/db/schema'
import { STAFF_DECISION_LETTER_TITLE } from '@/features/applications/staffDecision'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardTypeBody } from '@/test/boardFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES, XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction, submitPanelForm } from '@/test/panelForm'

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
const { default: ApplicationPage } = await import('./page')

const signal = new AbortController().signal
const NOW = at('2027-04-14')
const SITE_TYPE = 'SP'
const ISSUING_TYPE = 'BI'
const REASON = 'The shed sits inside the ten foot side setback.'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    SITE_TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, SITE_TYPE, SITE_TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    ISSUING_TYPE,
    appTypeBody({
      key: ISSUING_TYPE,
      prefix: ISSUING_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', 'xx.bp.validity', 'xx.bp.completeness'],
      workflow: {
        allowsDirectIssue: false,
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

async function freshCase(typeKey: string, state: string): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    {
      state,
      receivedDate: '2027-03-02',
      completedDate: state === 'submitted' ? null : '2027-03-03',
    },
    at('2027-03-02'),
    typeKey,
  )
  return { kind: 'application', id: made.applicationId }
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

async function titlesOf(target: CaseRef): Promise<string[]> {
  const rows = await handle.db
    .select({ title: documents.title, kind: documents.docKind })
    .from(documents)
    .where(and(eq(documents.recordKind, 'application'), eq(documents.recordId, target.id)))
  return rows.map((r) => `${r.kind}:${r.title}`)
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

async function formOf(target: CaseRef, transitionKey: string) {
  const panel = await loadCasePanel(handle.db, target, world.staff, signal, NOW)
  return panel?.moves.find((m) => m.transitionKey === transitionKey)?.form
}

describe('a move with an official action of its own', () => {
  it('refuses a board acceptance posted to the generic form and records no vote', async () => {
    const target = await freshCase(SITE_TYPE, 'submitted')
    expect(await formOf(target, 'accept')).toBe('board_acceptance')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'accept',
      { outcome: 'accepted', voted_on: '2027-04-14', motion: 'Accept the application.' },
      NOW,
    )
    expect(sent.ok).toBe(false)
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
    expect(await rowOf(target)).toMatchObject({ state: 'submitted', completedDate: null })
  })

  it('refuses a staff denial from the panel form without a reason', async () => {
    const target = await freshCase('BP', 'under_review')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'decide',
      { acted_on: '2027-04-14', outcome: 'denied' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: false, fieldErrors: { note: expect.any(String) } })
    expect(await rowOf(target)).toMatchObject({ state: 'under_review' })
  })

  it('records a staff denial from the panel form with its reason and decision letter', async () => {
    const target = await freshCase('BP', 'under_review')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'decide',
      { acted_on: '2027-04-13', outcome: 'denied', note: REASON },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'denied', decisionReason: REASON })
    expect(await titlesOf(target)).toContain(`attachment:${STAFF_DECISION_LETTER_TITLE}`)
    expect((await caseTransitionsFor(handle.db, target)).at(-1)).toMatchObject({
      effectiveOn: '2027-04-13',
    })
  })

  it('denies a permit at intake through the staff deny button', async () => {
    const target = await freshCase('BP', 'submitted')
    const row = await rowOf(target)
    const sent = await postAction(
      handle.db,
      world.staff,
      transitionAction,
      {
        applicationId: target.id,
        to: 'denied',
        expectedRowVersion: String(row?.rowVersion ?? 1),
        reason: REASON,
      },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'denied', decisionReason: REASON })
    expect(await titlesOf(target)).toContain(`attachment:${STAFF_DECISION_LETTER_TITLE}`)
  })

  it('issues from the panel form with the permit document and closes on issuance', async () => {
    const target = await freshCase(ISSUING_TYPE, 'decided')
    expect(await formOf(target, 'issue')).toBe('generic')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'issue',
      { acted_on: '2027-04-14' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'closed', closureReason: 'issuance' })
    expect((await titlesOf(target)).some((t) => t.startsWith('issued_permit:'))).toBe(true)
  })

  it('points the board acceptance on the page at the board panel that holds its form', async () => {
    const html = await pageOf(await freshCase(SITE_TYPE, 'submitted'))
    expect(html).toContain('data-form="board_acceptance"')
    expect(sectionOf(html, 'Board')).toContain('<form')
  })

  it('denies a permit at intake from the panel form with its reason and letter', async () => {
    const target = await freshCase('BP', 'submitted')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'refuse_at_intake',
      { acted_on: '2027-04-14', note: REASON },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'denied', decisionReason: REASON })
    expect(await titlesOf(target)).toContain(`attachment:${STAFF_DECISION_LETTER_TITLE}`)
  })

  it('records a staff approval from the panel form with its decision letter', async () => {
    const target = await freshCase(ISSUING_TYPE, 'under_review')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'decide',
      { acted_on: '2027-04-14', outcome: 'approved' },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect(await rowOf(target)).toMatchObject({ state: 'decided' })
    expect(await titlesOf(target)).toContain(`attachment:${STAFF_DECISION_LETTER_TITLE}`)
  })
})
