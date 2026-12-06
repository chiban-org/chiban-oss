import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadBoardPanel } from '@/features/boards/panelData'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { PARITY_TYPE, publishParityType } from '@/test/applicationParity'
import { submitBoardApplication } from '@/test/boardFixtures'
import { recommendedCase, transmittedCase } from '@/test/casePanelFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import { planWork } from './pinnedPlan'
import { loadPlanInput } from './planInput'
import type { PlanActionKind } from './planTypes'

const signal = new AbortController().signal
const NOW = at('2027-03-10')
const ABILITIES: PlanActionKind[] = [
  'assign_reviewer',
  'mark_complete',
  'record_code_edition',
  'record_payment',
]

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function planOf(world: { staff: AppLifecycleWorld['staff'] }, id: string) {
  const view = await getStaffApplicationView(handle.db, world.staff, id, NOW, signal)
  if (view === null) throw new Error('no view')
  const board = await loadBoardPanel(handle.db, world.staff, id, signal)
  const input = await loadPlanInput(handle.db, {
    ref: { kind: 'application', id },
    viewer: world.staff,
    signal,
    now: NOW,
  })
  if (input === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no plan input')
  return planWork(
    view,
    board,
    { reviewers: 0, abilities: new Set(ABILITIES), responsible: null },
    input,
  )
}

function shape(plan: Awaited<ReturnType<typeof planOf>>) {
  return {
    task: plan.now?.task ?? null,
    actor: plan.now?.actor ?? null,
    titles: plan.groups.map((g) => g.title),
    labels: plan.groups.flatMap((g) => g.rows.map((r) => [r.label, r.done])),
  }
}

describe('the work plan of a pinned application against what the core plan did', () => {
  let world: AppLifecycleWorld

  beforeEach(async () => {
    handle = await makeTestDb()
    world = await setupAppLifecycleWorld(handle.db)
    await publishParityType(handle.db, world)
  })

  async function pinnedIn(state: string, typeKey: string, patch = {}): Promise<string> {
    const fields = { state, ...patch }
    return (await makeApplication(handle.db, world, fields, at('2027-03-01'), typeKey))
      .applicationId
  }

  const ISSUE_GATES = [
    ['Conditions that block issuance met', true],
    ['Fees paid', true],
  ]
  const CLOSE = {
    task: 'Close the permit',
    actor: 'town',
    titles: ['Before it can be closed'],
    labels: [['Closing requirement met', true]],
  }

  it.each([
    [
      'submitted',
      {},
      {
        task: 'Mark the application complete',
        actor: 'town',
        titles: ['Before review starts', 'Before it can be issued'],
        labels: [['Marked complete', false], ...ISSUE_GATES],
      },
    ],
    [
      'under_review',
      { completedDate: '2027-03-03' },
      {
        task: 'Approve the application',
        actor: 'town',
        titles: ['Before the decision', 'Before it can be issued'],
        labels: [['Reviews signed off', true], ...ISSUE_GATES],
      },
    ],
    [
      'decided',
      { completedDate: '2027-03-03' },
      {
        task: 'Issue the permit',
        actor: 'town',
        titles: ['Before it can be issued'],
        labels: ISSUE_GATES,
      },
    ],
    ['issued', { completedDate: '2027-03-03', issuedOn: '2027-03-12' }, CLOSE],
    ['suspended', { completedDate: '2027-03-03', issuedOn: '2027-03-12' }, CLOSE],
  ])('plans a permit in %s the way the core plan did', async (state, patch, expected) => {
    const pinned = await pinnedIn(state, PARITY_TYPE, patch)
    expect(shape(await planOf(world, pinned))).toEqual(expected)
  })

  it.each([
    [
      'submitted',
      {
        task: 'Issue the abutter list',
        actor: 'town',
        titles: ['Before the hearing'],
        labels: [
          ['Abutter list issued', false],
          ['Hearing scheduled', false],
        ],
      },
    ],
    [
      'under_review',
      { task: 'Hold the hearing and record the decision', actor: 'board', titles: [], labels: [] },
    ],
    [
      'decided',
      {
        task: 'Mark the approval in effect',
        actor: 'town',
        titles: ['Before it can be issued'],
        labels: ISSUE_GATES,
      },
    ],
  ])('plans a board application in %s the way the core plan did', async (state, expected) => {
    const pinned = await pinnedIn(state, world.zbaTypeKey, { completedDate: '2027-03-03' })
    expect(shape(await planOf(world, pinned))).toEqual(expected)
  })

  it.each([
    ['denied', 'This application was denied.'],
    ['closed', 'This permit is closed.'],
  ])('says only the outcome of a case that is %s', async (state, sentence) => {
    const pinned = await pinnedIn(state, PARITY_TYPE)
    const plan = await planOf(world, pinned)
    expect({ sentence: plan.sentence, now: plan.now, groups: plan.groups }).toEqual({
      sentence,
      now: null,
      groups: [],
    })
  })

  it('offers the decision of a permit under review through the move form', async () => {
    const pinned = await pinnedIn('under_review', PARITY_TYPE, { completedDate: '2027-03-03' })
    const plan = await planOf(world, pinned)
    expect(plan.now).toMatchObject({
      task: 'Approve the application',
      action: { kind: 'move', transitionKey: 'decide' },
    })
  })
})

describe('the work plan of a pinned case waiting on another body', () => {
  let world: MapAmendmentWorld

  beforeEach(async () => {
    setActivePackForTest(XX_MAP_AMENDMENT)
    handle = await makeTestDb()
    world = await setupMapAmendmentWorld(handle.db)
  })

  it('shows the next move as the step, not the plain board step', async () => {
    const id = await transmittedCase(handle.db, world)
    const plan = await planOf(world, id)
    expect(plan.now).toMatchObject({
      task: 'Legislative body final action',
      actor: 'board',
      action: { kind: 'move', transitionKey: 'final_action' },
    })
  })

  it('asks for the completeness step and no hearing meeting of a filed application', async () => {
    const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-04')
    const plan = await planOf(world, id)
    const keys = plan.groups.flatMap((g) => g.rows.map((r) => r.key))
    expect({
      keys: keys.filter((k) => k.startsWith('board') || k === 'completeness'),
      now: plan.now?.action,
    }).toEqual({
      keys: ['completeness'],
      now: { kind: 'mark_complete' },
    })
  })

  it('shows the commission step while the commission has the case', async () => {
    const id = await recommendedCase(handle.db, world)
    const plan = await planOf(world, id)
    expect(plan.now?.action).toMatchObject({ kind: 'move' })
  })
})
