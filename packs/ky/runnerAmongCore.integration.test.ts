import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recentApplicationActivity } from '@/features/applications/activity'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import { queueFacets } from '@/features/queue/queueFacets'
import { statesForTab } from '@/features/queue/stateScopes'
import { countWorkQueue, listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import { applicationMatches } from '@/features/search/applicationMatches'
import { loadSearchScope } from '@/features/search/searchScope'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import {
  commissionMeeting,
  createLegislativeBody,
  recommendedCase,
} from '@/test/packSuite/mapAmendments'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'
import { type SuiteWorld, suiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PLAN = KY_MAP_AMENDMENT_PLAN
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
  const suite = SUITE_PACKS.find((s) => s.id === 'ky')
  if (suite === undefined) throw new Error('no ky suite')
  world = await suiteWorld(handle.db, suite)
  await createLegislativeBody(handle.db, world, PLAN)
  const now = atSuiteTime(d('2027-03-02'))
  pinnedDraft = (await makeApplication(handle.db, world, {}, now, 'MA')).applicationId
  coreDraft = (await makeApplication(handle.db, world, {}, now, 'BP')).applicationId
  bp = (await makeApplication(handle.db, world, { state: 'under_review' }, now, 'BP')).applicationId
  variance = (await makeApplication(handle.db, world, { state: 'decided' }, now, 'VAR'))
    .applicationId
  const meetingId = await commissionMeeting(handle.db, world, PLAN.hearingOn)
  ma = await recommendedCase(handle.db, world, PLAN, meetingId)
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
    const text = JSON.stringify(await surfacesFor(ma))
    expect(text).not.toContain('awaiting_legislative_body')
    expect(text).not.toContain('undefined')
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
