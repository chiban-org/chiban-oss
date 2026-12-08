import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  filedWithoutList,
  firedUnderRegime,
  LATE_DENIAL_FORM,
  lapsedCase,
  petitionedCase,
  recommendedCase,
  requestForm,
  transmittedCase,
} from '@/test/casePanelFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { firedCase } from '@/test/mapAmendmentFired'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { at } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { staffActor } from '@/test/parcels'

interface MockState {
  db: unknown
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === 'chiban_csrf' ? { value: 'tok' } : undefined),
    }),
  headers: () =>
    Promise.resolve(
      new Headers({
        origin: 'https://alderpond.example',
        host: 'alderpond.example',
        'sec-fetch-site': 'same-origin',
      }),
    ),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const { loadCasePanel } = await import('./casePanelView')
const { recordMoveAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/caseMoveActions'
)
const { recordCourtRulingAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/courtRulingActions'
)
const { recordPropertyLocationAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/propertyLocationActions'
)

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  data.set('csrf_token', 'tok')
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function submitMove(
  applicationId: string,
  transitionKey: string,
  values: Record<string, unknown>,
  now: Date,
  actor: Actor = world.staff,
  rowVersion?: number,
) {
  state.actor = actor
  const rendered =
    rowVersion ??
    (await loadCaseRow(handle.db, { kind: 'application', id: applicationId }))?.rowVersion
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  try {
    return await recordMoveAction(
      form({
        applicationId,
        transitionKey,
        expectedRowVersion: String(rendered),
        values: JSON.stringify(values),
      }),
    )
  } finally {
    vi.useRealTimers()
  }
}

const panelOf = (id: string, now?: Date) =>
  loadCasePanel(handle.db, { kind: 'application', id }, world.staff, signal, now)
const moveOf = (panel: Awaited<ReturnType<typeof panelOf>>, key: string) =>
  panel?.moves.find((m) => m.transitionKey === key)

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the case panel on a map amendment', () => {
  it('lists the transmittal and the staff withdrawal once recommended', async () => {
    const panel = await panelOf(await recommendedCase(handle.db, world))
    expect(panel?.moves.map((m) => m.transitionKey)).toEqual(['transmit', 'withdraw'])
  })

  it('defaults the transmittal recipient to the legislative board and the date to today', async () => {
    const panel = await panelOf(await recommendedCase(handle.db, world), at('2027-03-12'))
    expect(moveOf(panel, 'transmit')).toMatchObject({
      earliestOn: '2027-03-10',
      latestOn: '2027-03-12',
      defaults: { recipient: 'Vellmora Council', sent_on: '2027-03-12' },
    })
  })

  it('lists the final action with no hints after the transmittal', async () => {
    const panel = await panelOf(await transmittedCase(handle.db, world), at('2027-03-21'))
    expect(moveOf(panel, 'final_action')).toMatchObject({
      earliestOn: '2027-03-20',
      latestOn: '2027-03-21',
      hints: [],
    })
  })

  it('offers the forward with the lapse date once the commission time ran out', async () => {
    const panel = await panelOf(await lapsedCase(handle.db, world), at('2027-03-16'))
    expect(moveOf(panel, 'forward')?.defaults).toMatchObject({ lapsed_on: '2027-03-15' })
  })

  it('offers a council vote on a fired case and records it', async () => {
    const app = await firedCase(handle.db, world)
    const move = moveOf(await panelOf(app, at('2027-06-13')), 'final_action_late')
    expect(move).toMatchObject({ earliestOn: '2027-03-20', latestOn: '2027-06-13' })
    expect(move?.hints).toEqual([
      'This replaces the outcome that became final by operation of law on June 8, 2027.',
    ])
    expect(
      await submitMove(app, 'final_action_late', LATE_DENIAL_FORM, at('2027-06-13')),
    ).toMatchObject({
      ok: true,
    })
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'denied' })
  })

  it('offers the late review request under the regime and records it', async () => {
    const app = await firedUnderRegime(handle.db, world)
    const move = moveOf(await panelOf(app, at('2027-06-03')), 'request_review_late')
    expect(move).toMatchObject({ earliestOn: '2027-05-04', latestOn: '2027-06-03' })
    const done = await submitMove(
      app,
      'request_review_late',
      requestForm('2027-05-24'),
      at('2027-06-03'),
    )
    expect(done).toMatchObject({ ok: true })
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'with_legislative_body',
      substep: 'with_legislative_body',
    })
  })

  it('refuses a form rendered before another clerk moved the case', async () => {
    const app = await recommendedCase(handle.db, world)
    const rendered = (await loadCaseRow(handle.db, { kind: 'application', id: app }))?.rowVersion
    const sent = await submitMove(
      app,
      'transmit',
      { sent_on: '2027-03-12', recipient: 'Vellmora Council' },
      at('2027-03-12'),
    )
    expect(sent).toMatchObject({ ok: true })
    const stale = await submitMove(
      app,
      'withdraw',
      { acted_on: '2027-03-12' },
      at('2027-03-12'),
      world.staff,
      rendered,
    )
    expect(stale).toMatchObject({ ok: false })
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'with_legislative_body' })
  })

  it('shows the history with the recommendation', async () => {
    const panel = await panelOf(await recommendedCase(handle.db, world))
    expect(panel?.history.map((h) => h.text)).toEqual([
      'Application complete, January 14, 2027.',
      'Commission recommendation: Approval with conditions, March 10, 2027.',
    ])
  })

  it('shows a viewer who cannot record no moves', async () => {
    const viewer = await staffActor(handle.db, 'finance')
    const app = await recommendedCase(handle.db, world)
    const panel = await loadCasePanel(handle.db, { kind: 'application', id: app }, viewer, signal)
    expect(panel?.moves).toEqual([])
    expect(panel?.state).toMatchObject({ key: 'awaiting_legislative_body', category: 'open' })
  })

  it('shows no panel for a case that is not on a lifecycle', async () => {
    const app = await recommendedCase(handle.db, world)
    await handle.db
      .update(applications)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(eq(applications.id, app))
    expect(await panelOf(app)).toBeNull()
  })
})

describe('recording a move through the generic action', () => {
  it('refuses acceptance to a finance clerk and without an abutter list', async () => {
    const filed = await filedWithoutList(handle.db, world, true)
    const clerk = await staffActor(handle.db, 'finance')
    const refused = await submitMove(
      filed,
      'accept',
      { completed_on: '2027-01-14' },
      at('2027-01-14'),
      clerk,
    )
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('permission') })
    const noList = await filedWithoutList(handle.db, world)
    expect(
      await submitMove(noList, 'accept', { completed_on: '2027-01-14' }, at('2027-01-14')),
    ).toMatchObject({
      ok: false,
    })
    expect(await stateOf(handle.db, noList)).toMatchObject({ state: 'filed', completedDate: null })
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(noList))
    expect(rows).toEqual([])
  })

  it('accepts a filed application with an abutter list', async () => {
    const filed = await filedWithoutList(handle.db, world, true)
    const done = await submitMove(filed, 'accept', { completed_on: '2027-01-14' }, at('2027-01-14'))
    expect(done).toMatchObject({ ok: true })
    expect(await stateOf(handle.db, filed)).toMatchObject({
      state: 'commission_review',
      completedDate: '2027-01-14',
    })
  })

  it('names the field a payload problem belongs to', async () => {
    const app = await transmittedCase(handle.db, world)
    const refused = await submitMove(
      app,
      'final_action',
      { voted_on: '2027-03-21' },
      at('2027-03-21'),
    )
    expect(refused).toEqual({
      ok: false,
      error: 'Enter outcome.',
      fieldErrors: { outcome: 'Enter outcome.' },
    })
  })

  it('records the property location and a court ruling through their forms', async () => {
    const filed = await filedWithoutList(handle.db, world)
    state.actor = world.staff
    const located = await recordPropertyLocationAction(
      form({ applicationId: filed, crossStreets: 'Mill Street and Ferry Road' }),
    )
    expect(located).toMatchObject({ ok: true })
    const { petitionId } = await petitionedCase(handle.db, world)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at('2027-07-01'))
    try {
      const ruled = await recordCourtRulingAction(
        form({ petitionId, ruledOn: '2027-07-01', outcome: 'dismissed' }),
      )
      expect(ruled).toMatchObject({ ok: true })
    } finally {
      vi.useRealTimers()
    }
  })
})
