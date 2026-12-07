import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applications, inspections } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { type CasePanelView, loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody, scheduleMeetings } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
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
    throw new Error('NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)
const { recordDecisionWithoutHearingAction } = await import(
  '@/app/(staff)/staff/boards/hearings/decisionActions'
)
const { markCompleteAction, transitionAction } = await import('./actions')
const { issueCertificateAction } = await import('@/app/(staff)/staff/inspections/actions')

const signal = new AbortController().signal
const NOW = at('2027-04-14')
const SITE_TYPE = 'SP'
const VOTES = ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for'].join('\n')

let handle: TestDb
let world: AppLifecycleWorld
const ref = (id: string): CaseRef => ({ kind: 'application', id })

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
  await scheduleMeetings(handle.db, world.staff, 'appeals', ['2027-04-15'])
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function freshCase(
  typeKey: string,
  state: string,
  patch: Record<string, unknown> = {},
): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state, receivedDate: '2027-03-02', completedDate: '2027-03-03', ...patch },
    at('2027-03-02'),
    typeKey,
  )
  return made.applicationId
}

const freshUnderReviewPermit = () => freshCase('BP', 'under_review')
const issuedPermit = () => freshCase('BP', 'issued', { issuedOn: '2027-03-12' })

async function renderPage(id: string, actor: Actor = world.staff): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    actor,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId: id }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    NOW,
  )
  return html
}

function buttonsOf(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1] ?? '')
}

async function panelOf(id: string): Promise<CasePanelView> {
  const panel = await loadCasePanel(handle.db, ref(id), world.staff, signal, NOW)
  if (panel === null) throw new Error('no panel')
  return panel
}

const genericMoveKeys = (panel: CasePanelView) =>
  panel.moves.filter((m) => m.form === 'generic').map((m) => m.transitionKey)

function minimalEntries(move: PanelMove): Record<string, string> {
  const entries: Record<string, string> = {}
  for (const field of move.fields) {
    if (!field.required || field.key in move.defaults) continue
    entries[field.key] =
      field.type === 'select'
        ? (field.options?.[0]?.value ?? '')
        : field.type === 'date'
          ? '2027-04-14'
          : 'x'
  }
  return entries
}

async function meetingOn(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) => and(equals(m.meetingDate, date), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function boardDecisionAction(id: string, entries: Record<string, string>) {
  return await postAction(
    handle.db,
    world.staff,
    recordDecisionWithoutHearingAction,
    {
      applicationId: id,
      meetingId: await meetingOn('2027-04-14'),
      motion: 'Move to approve as presented.',
      votes: VOTES,
      findings: 'The proposal meets each criterion of the ordinance.',
      ...entries,
    },
    NOW,
  )
}

async function stateOf(id: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  return row
}

describe('the staff page of a pinned permit', () => {
  it('shows the panel with the state label and the moves the viewer may make', async () => {
    const html = await renderPage(await freshUnderReviewPermit())
    expect(html).toContain('Under review')
    expect(buttonsOf(html)).toEqual(
      expect.arrayContaining(['Approve the application', 'Withdraw the application']),
    )
  })

  it('keeps the withdrawal under More actions and points the panel there', async () => {
    const html = await renderPage(await freshUnderReviewPermit())
    expect(sectionOf(html, 'Withdraw')).toContain('Record this under More actions.')
    expect(html.match(/name="transitionKey" value="withdraw"/g)).toHaveLength(2)
    expect(html).toMatch(/data-variant="destructive"[^>]*>Withdraw the application</)
  })

  it('routes a board decision to the board decision form', async () => {
    const html = await renderPage(await freshCase(SITE_TYPE, 'under_review'))
    expect(html).toContain('data-form="board_decision"')
    expect(html).toContain('name="votes"')
  })

  it('records the board decision through that form', async () => {
    const id = await freshCase(SITE_TYPE, 'under_review')
    expect(
      await boardDecisionAction(id, { outcome: 'approved', votedOn: '2027-04-14' }),
    ).toMatchObject({ ok: true })
    expect(await stateOf(id)).toMatchObject({ state: 'decided', stateCategory: 'decided' })
  })

  it('records the staff decision through its form', async () => {
    const id = await freshUnderReviewPermit()
    const row = await stateOf(id)
    const result = await postAction(
      handle.db,
      world.staff,
      transitionAction,
      {
        applicationId: id,
        to: 'denied',
        expectedRowVersion: String(row?.rowVersion ?? 1),
        reason: 'The shed sits inside the ten foot side setback.',
      },
      NOW,
    )
    expect(result).toEqual({ ok: true, message: expect.any(String) })
    expect(await stateOf(id)).toMatchObject({ state: 'denied' })
  })

  it('records the acceptance through its form', async () => {
    const id = await freshCase('BP', 'submitted', { completedDate: null })
    const html = await renderPage(id)
    expect(sectionOf(html, 'Do this now')).toContain('name="completedDate"')
    expect(html.match(/name="completedDate"/g)).toHaveLength(1)
    expect(sectionOf(html, 'Find complete')).toContain('Record this from Do this now.')
    const result = await postAction(
      handle.db,
      world.staff,
      markCompleteAction,
      { applicationId: id, completedDate: '2027-04-14' },
      NOW,
    )
    expect(result).toMatchObject({ ok: true })
    expect(await stateOf(id)).toMatchObject({ state: 'under_review' })
  })

  it('shows the inspections panel on an issued permit and not before', async () => {
    expect(await renderPage(await issuedPermit())).toContain('data-panel="inspections"')
    expect(await renderPage(await freshUnderReviewPermit())).not.toContain(
      'data-panel="inspections"',
    )
  })

  it('offers no expiry or suspension button', async () => {
    const buttons = buttonsOf(await renderPage(await issuedPermit()))
    expect(buttons.filter((b) => /Expire|Suspend/.test(b))).toEqual([])
  })

  it('routes the close of a certificate type to the certificate form and records it', async () => {
    const id = await issuedPermit()
    expect(await renderPage(id)).toContain('data-form="certificate"')
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, id))
    await handle.db.insert(inspections).values({
      applicationId: id,
      checklistVersionId: (app?.configPins as { applicationType: string }).applicationType,
      inspectionType: 'final',
      isFinal: true,
      channel: 'phone',
      contactName: 'Pat Contact',
      ...withStatus('inspection', 'passed'),
      bookingStatus: 'none',
      scheduledDate: '2027-04-10',
      resultRecordedBy: world.staff.userId,
      resultRecordedAt: new Date('2027-04-10T15:00:00Z'),
    })
    const result = await postAction(
      handle.db,
      world.staff,
      issueCertificateAction,
      { applicationId: id, issuedOn: '2027-04-14', expectedRowVersion: String(app?.rowVersion) },
      NOW,
    )
    expect(result).toMatchObject({ ok: true })
    expect(await stateOf(id)).toMatchObject({ state: 'closed' })
  })

  it('records every generic move the page offers through its form', async () => {
    const keys = genericMoveKeys(await panelOf(await freshUnderReviewPermit()))
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      const id = await freshUnderReviewPermit()
      const panel = await panelOf(id)
      const move = panel.moves.find((m) => m.transitionKey === key)
      expect(
        await submitPanelForm(
          handle.db,
          world.staff,
          ref(id),
          key,
          minimalEntries(move as PanelMove),
          NOW,
        ),
      ).toMatchObject({ ok: true })
    }
  })
})
