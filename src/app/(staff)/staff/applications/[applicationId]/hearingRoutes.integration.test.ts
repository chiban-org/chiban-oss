import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { hearings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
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
import { XX_INTAKE_LIFECYCLES, XX_REVIEW_HEARING_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'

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

const { default: ApplicationPage } = await import('./page')

const signal = new AbortController().signal
const TYPE = 'RV'
const VOTES = ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for', 'Drew Hale: against']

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
    TYPE,
    boardTypeBody(XX_REVIEW_HEARING_KEY, TYPE, TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
  await scheduleMeetings(handle.db, world.staff, 'appeals', ['2027-04-15'])
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submitted(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: '2027-03-02' },
    at('2027-03-02'),
    TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function panelMeeting(): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'review_panel')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) =>
      and(equals(m.meetingDate, '2027-04-15'), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function pageOf(target: CaseRef, day: string): Promise<string> {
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
    at(day),
  )
  return html
}

function routedForm(html: string, form: string): string {
  return html.split(`data-form="${form}"`)[1]?.split('</div>')[0] ?? ''
}

async function openHearing(target: CaseRef): Promise<string> {
  const { scheduleHearingAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
  const sent = await postAction(
    handle.db,
    world.staff,
    scheduleHearingAction,
    { applicationId: target.id, meetingId: await panelMeeting(), kind: 'public_hearing' },
    at('2027-03-09'),
  )
  expect(sent).toMatchObject({ ok: true })
  const [row] = await handle.db.select().from(hearings).where(eq(hearings.applicationId, target.id))
  return row?.id ?? ''
}

describe('the hearing routes on the case panel', () => {
  it('points opening the hearing at the hearings panel instead of a form that refuses it', async () => {
    const target = await submitted()
    const panel = await loadCasePanel(handle.db, target, world.staff, signal, at('2027-03-09'))
    expect(panel?.moves.find((m) => m.transitionKey === 'open_hearing')?.form).toBe('hearing')
    const html = await pageOf(target, '2027-03-09')
    const routed = routedForm(html, 'hearing')
    expect(routed).toContain('href="#hearings"')
    expect(routed).not.toContain('<form')
    expect(sectionOf(html, 'Hearings and decisions')).toContain('<form')
  })

  it('links the board decision to the held hearing, where the decision is recorded', async () => {
    const target = await submitted()
    const hearingId = await openHearing(target)
    await handle.db
      .update(hearings)
      .set({ status: 'held', heldOn: '2027-04-15' })
      .where(eq(hearings.id, hearingId))
    const routed = routedForm(await pageOf(target, '2027-04-16'), 'board_decision')
    expect(routed).toContain(`href="/staff/boards/hearings/${hearingId}"`)
    expect(routed).not.toContain('Hold the hearing')
    const { recordDecisionAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const sent = await postAction(
      handle.db,
      world.staff,
      recordDecisionAction,
      {
        applicationId: target.id,
        hearingId,
        votedOn: '2027-04-15',
        outcome: 'approved',
        motion: 'Move to approve as presented.',
        votes: VOTES.join('\n'),
        findings: 'The proposal meets each criterion of the ordinance.',
      },
      at('2027-04-16'),
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, target)).at(-1)).toMatchObject({
      transitionKey: 'decide',
      outcome: 'approved',
    })
  })
})
