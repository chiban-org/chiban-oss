import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { recentApplicationActivity } from '@/features/applications/activity'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import type { Actor } from '@/features/auth/actor'
import { loadBoardsView } from '@/features/boards/boardsView'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import { getParcelHistory } from '@/features/parcels/parcelHistory'
import { endApplication } from '@/features/portal/endApplication'
import { loadPortalHome } from '@/features/portal/homeView'
import { queueFacets } from '@/features/queue/queueFacets'
import { statesForTab } from '@/features/queue/stateScopes'
import { countWorkQueue, listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import { permitVolumeReport } from '@/features/reports/permitVolume'
import { applicationMatches } from '@/features/search/applicationMatches'
import { loadSearchScope } from '@/features/search/searchScope'
import { makeTestDb, type TestDb } from '@/test/db'
import { adoptRecommendedCase } from '@/test/kyFollowUpFixtures'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import type { SuiteWorld } from '@/test/packSuite/world'
import { staffActor } from '@/test/parcels'
import { setupRunnerAmongCore } from '@/test/runnerAmongCoreWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NEEDS_ACTION_FILTER: WorkQueueFilters = {}
const OPEN_CHIP = applicationChipStatus(
  applicationStatusOf({
    state: 'under_review',
    stateCategory: 'open',
    lifecycleKey: null,
    lifecycleVersion: null,
  }),
)

let handle: TestDb
let world: SuiteWorld
let ma: string
let bp: string
let variance: string
let coreDraft: string
let pinnedDraft: string

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  ;({ world, ma, bp, variance, coreDraft, pinnedDraft } = await setupRunnerAmongCore(handle.db))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const ALL_TAB: WorkQueueFilters = { states: statesForTab('all') ?? [] }

const queue = async (filters: WorkQueueFilters = ALL_TAB) =>
  (
    await listWorkQueue(
      handle.db,
      world.staff,
      { filters, limit: 50 },
      signal,
      atSuiteTime(d('2027-03-16')),
    )
  ).rows

function pickStatus(view: Awaited<ReturnType<typeof getStaffApplicationView>>) {
  return view === null
    ? null
    : {
        status: view.status,
        nextTransitions: view.nextTransitions,
        allowedMoves: view.allowedMoves,
      }
}

async function surfacesFor(id: string) {
  const now = atSuiteTime(d('2027-03-16'))
  const scope = await loadSearchScope(handle.db, world.staff, signal)
  return {
    queue: (await queue()).find((r) => r.applicationId === id),
    search: (await applicationMatches(handle.db, scope, 'MA-', signal)).rows.filter(
      (r) => r.key === id,
    ),
    view: pickStatus(await getStaffApplicationView(handle.db, world.staff, id, now, signal)),
    activity: await recentApplicationActivity(handle.db, world.staff, id, signal),
  }
}

const RAW_KEY = /[a-z]+_[a-z]+/

function shownText(surfaces: Awaited<ReturnType<typeof surfacesFor>>): string[] {
  const { queue: row, search, view, activity } = surfaces
  return [
    row?.statusText,
    row?.status.label,
    row?.substepLabel,
    row?.nextDueLabel,
    ...search.flatMap((r) => [r.title, r.detail, r.chip?.label]),
    view?.status.label,
    view?.status.portalLabel,
    ...activity.map((a) => a.what),
  ].filter((text): text is string => typeof text === 'string')
}

function undefinedPaths(value: unknown, path = 'surface'): string[] {
  if (value === undefined) return [path]
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, inner]) => undefinedPaths(inner, `${path}.${key}`))
}

describe('a map amendment on the runner among core cases, in the queue, search and activity', () => {
  it('lists the map amendment in the queue with its lifecycle label', async () => {
    const rows = await queue()
    expect(rows.find((r) => r.applicationId === ma)).toMatchObject({
      statusText: 'Awaiting transmittal, recommended',
    })
    expect(rows.map((r) => r.applicationId)).toEqual(expect.arrayContaining([ma, bp, variance]))
  })

  it('filters by category and offers a category facet', async () => {
    const ids = (await queue({ categories: ['open'] })).map((r) => r.applicationId).sort()
    expect(ids).toEqual([ma, bp].sort())
    const facets = await queueFacets(
      handle.db,
      world.staff,
      { filters: ALL_TAB, now: atSuiteTime(d('2027-03-16')) },
      signal,
    )
    expect(Object.fromEntries(facets.categories)).toMatchObject({ open: 2, decided: 1, intake: 2 })
  })

  it('counts it under needs action and leaves both drafts out', async () =>
    expect(
      await countWorkQueue(handle.db, world.staff, [NEEDS_ACTION_FILTER], d('2027-03-16'), signal),
    ).toEqual([2]))

  it('finds it in search with its label', async () => {
    const scope = await loadSearchScope(handle.db, world.staff, signal)
    const rows = (await applicationMatches(handle.db, scope, 'MA-', signal)).rows
    expect(rows.find((r) => r.key === ma)?.chip).toEqual({
      status: OPEN_CHIP,
      label: 'Awaiting transmittal, recommended',
    })
  })

  it('shows no raw key on any of these surfaces', async () => {
    const surfaces = await surfacesFor(ma)
    const shown = shownText(surfaces)
    expect(shown).toContain('Awaiting transmittal, recommended')
    expect(shown.filter((text) => RAW_KEY.test(text))).toEqual([])
    expect(undefinedPaths(surfaces)).toEqual([])
  })

  it('words a runner move in the activity feed with the lifecycle state label', async () => {
    const phrases = (await surfacesFor(ma)).activity.map((a) => a.what)
    expect(phrases).toContain('Moved the application to Awaiting transmittal')
  })

  it('reads a pinned draft as a core draft', async () => {
    const row = (await queue()).find((r) => r.applicationId === pinnedDraft)
    expect(row).toMatchObject({ state: 'draft', statusText: 'Draft' })
    expect(coreDraft).not.toBe(pinnedDraft)
  })
})

const rowOf = async (id: string) => {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  return row
}
const rowVersionOf = async (id: string) => (await rowOf(id))?.rowVersion ?? 0

describe('the same map amendment in the portal, boards, parcel history and reports', () => {
  it('shows the portal status', async () =>
    expect(
      (await loadPortalHome(handle.db, world.applicant, signal)).find((r) => r.id === ma),
    ).toMatchObject({ status: { portalLabel: 'Under review', category: 'open' } }))

  it('keeps a pinned draft in the portal as a draft', async () =>
    expect(
      (await loadPortalHome(handle.db, world.applicant, signal)).find((r) => r.id === pinnedDraft),
    ).toMatchObject({ state: 'draft', group: 'needs_you' }))

  it('lists it on the boards view and in parcel history', async () => {
    const view = await loadBoardsView(handle.db, world.staff, signal, atSuiteTime(d('2027-03-16')))
    const lines = (view?.sections ?? []).flatMap((s) => s.applications)
    expect(lines.find((l) => l.id === ma)?.stateText).toBe('Awaiting transmittal, recommended')
    const history = await getParcelHistory(
      handle.db,
      world.parcelId,
      { kind: 'actor', actor: world.staff },
      signal,
    )
    expect(JSON.stringify(history.own)).toContain('Awaiting transmittal')
  })

  it('lets the applicant withdraw it and counts the withdrawal', async () => {
    atSuiteTime(d('2027-03-20'))
    const ended = await endApplication(
      handle.db,
      world.applicant,
      { applicationId: ma, expectedRowVersion: await rowVersionOf(ma), ending: 'withdraw' },
      signal,
    )
    expect(ended.ok).toBe(true)
    expect(await rowOf(ma)).toMatchObject({ state: 'withdrawn', stateCategory: 'closed_other' })
    const march = { from: d('2027-03-01'), to: d('2027-03-31') }
    const report = await permitVolumeReport(handle.db, world.admin, march, signal)
    expect(report.ok ? report.value.find((r) => r.type === 'MA') : null).toMatchObject({
      withdrawn: 1,
    })
  })

  it('adds a runner withdrawal to a core one of the same type and month', async () => {
    atSuiteTime(d('2027-03-20'))
    await endApplication(
      handle.db,
      world.applicant,
      { applicationId: ma, expectedRowVersion: await rowVersionOf(ma), ending: 'withdraw' },
      signal,
    )
    await endApplication(
      handle.db,
      world.applicant,
      { applicationId: pinnedDraft, expectedRowVersion: 1, ending: 'delete_draft' },
      signal,
    )
    await handle.db.execute(
      sql`update audit_log set at = '2027-03-20T15:00:00Z' where entity_id = ${pinnedDraft}`,
    )
    const march = { from: d('2027-03-01'), to: d('2027-03-31') }
    const report = await permitVolumeReport(handle.db, world.admin, march, signal)
    expect(report.ok ? report.value.find((r) => r.type === 'MA') : null).toMatchObject({
      withdrawn: 2,
    })
  })

  it('refuses an applicant withdrawal after adoption and from a non-party', async () => {
    await adoptRecommendedCase(ma, { votedOn: d('2027-05-03') })
    const stranger = await staffActor(handle.db, 'applicant')
    const withdraw = (actor: Actor, id: string) =>
      endApplication(
        handle.db,
        actor,
        { applicationId: id, expectedRowVersion: 1, ending: 'withdraw' },
        signal,
      )
    expect(await withdraw(world.applicant, ma)).toMatchObject({
      ok: false,
      error: 'invalid_transition',
    })
    expect(await withdraw(stranger, ma)).toMatchObject({ ok: false, error: 'forbidden' })
  })

  it('deletes a pinned draft through the core path', async () => {
    const ended = await endApplication(
      handle.db,
      world.applicant,
      { applicationId: pinnedDraft, expectedRowVersion: 1, ending: 'delete_draft' },
      signal,
    )
    expect(ended.ok).toBe(true)
    expect(await rowOf(pinnedDraft)).toMatchObject({
      state: 'withdrawn',
      stateCategory: 'closed_other',
    })
  })
})
