import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import * as spied from '@/features/lifecycle/vocabulary/steps/index'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import type { VocabularySweep } from '@/features/lifecycle/vocabulary/types'
import { setActivePackForTest } from '@/features/packs/registry'
import type { FactCondition, LifecycleTransition } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  move,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import { withRuleField } from '@/test/packs/xx/vocabulary/helpers'
import type { CivilDate } from '@/types/civilDate'

vi.mock('@/features/lifecycle/vocabulary/steps/index', async (original) => {
  const real = await original<typeof import('@/features/lifecycle/vocabulary/steps/index')>()
  return {
    ...real,
    evaluateFact: vi.fn((_ctx: unknown, cond: { fact: string }) =>
      cond.fact === 'probe_fact' ? true : undefined,
    ),
    loadFacts: vi.fn(() => Promise.resolve({})),
    moveProblems: vi.fn(() => Promise.resolve([])),
    PROBLEM_COPY: { probe_problem: 'The probe found a problem.' },
    onClockChange: vi.fn(() => Promise.resolve()),
    onCaseOpened: vi.fn(() => Promise.resolve()),
    SWEEP: { cases: vi.fn(), sweepCase: vi.fn() },
  }
})

const signal = new AbortController().signal
const mocked = vi.mocked(spied)
const sweep = spied.SWEEP as unknown as {
  cases: Mock<VocabularySweep['cases']>
  sweepCase: Mock<VocabularySweep['sweepCase']>
}

const VOTE = {
  outcome: 'grant',
  voted_on: '2027-02-10',
  motion: 'Move to grant',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
}

const MEET_MILESTONE: LifecycleTransition = {
  key: 'meet_milestone',
  label: 'Meet a milestone',
  from: 'before_land_board',
  action: {
    type: 'staff_action',
    extraFields: [{ key: 'milestone', label: 'Milestone', type: 'text', required: true }],
  },
  actors: ['official'],
  emits: ['xx.milestone_met'],
  instanceField: 'milestone',
}

const MILESTONES = xxLifecycleWith(
  (l) => ({ ...l, transitions: [...l.transitions, MEET_MILESTONE] }),
  {
    ...withRuleField(XX_LIFECYCLE.manifest, XX_SR_DECISION_KEY, {
      satisfiedBy: ['xx.milestone_met'],
    }),
    events: [
      ...(XX_LIFECYCLE.manifest.events ?? []),
      { key: 'xx.milestone_met', label: 'Milestone met' },
    ],
  },
)

let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  vi.clearAllMocks()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function clockChanges() {
  return mocked.onClockChange.mock.calls.map(([, change]) => [
    change.clock.ruleKey,
    change.from,
    change.to,
  ])
}

describe('the vocabulary wiring', () => {
  it('tells the module once when a case opens', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    expect(mocked.onCaseOpened).toHaveBeenCalledTimes(1)
    expect(mocked.onCaseOpened.mock.calls[0]?.[1]).toEqual(ref)
  })

  it('asks the module for problems once per move and once per blocked move row', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    mocked.moveProblems.mockClear()
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    expect(mocked.moveProblems).toHaveBeenCalledTimes(1)
    mocked.moveProblems.mockClear()
    const offered = await availableMoves(handle.db, ref, world.staff, signal)
    await blockedMoves(handle.db, ref, world.staff, signal)
    expect(mocked.moveProblems).toHaveBeenCalledTimes(offered.length)
  })

  it('answers a condition the module claims and loads its facts once per context', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    mocked.loadFacts.mockClear()
    const ctx = await loadFactContext(handle.db, ref, signal)
    expect(mocked.loadFacts).toHaveBeenCalledTimes(1)
    expect(evaluateCondition(ctx, { fact: 'probe_fact' } as unknown as FactCondition)).toBe(true)
    expect(mocked.evaluateFact).toHaveBeenCalled()
  })

  it('reports each status change the clock step makes', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    mocked.onClockChange.mockClear()
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    expect(clockChanges()).toEqual([[XX_SR_DECISION_KEY, null, 'running']])
    mocked.onClockChange.mockClear()
    await move(handle.db, world, ref, 'decide', VOTE, '2027-02-10')
    expect(clockChanges().filter(([key]) => key === XX_SR_DECISION_KEY)).toEqual([
      [XX_SR_DECISION_KEY, 'running', 'met'],
    ])
  })

  it('sweeps each case the module returns in its own transaction', async () => {
    const one = await openSiteReview(handle.db, world, '2027-01-04')
    const two = await openSiteReview(handle.db, world, '2027-01-05')
    const seen: Tx[] = []
    sweep.cases.mockResolvedValue([one, two])
    sweep.sweepCase.mockImplementation((tx, ref) => {
      seen.push(tx)
      return ref.id === two.id
        ? Promise.reject(new AppError(ErrorIds.DB_INVARIANT, 'probe'))
        : Promise.resolve()
    })
    const swept = await runVocabularySweeps(handle.db, '2027-01-06' as CivilDate, signal)
    expect(sweep.cases).toHaveBeenCalledTimes(1)
    expect(sweep.sweepCase.mock.calls.map(([, ref]) => ref)).toEqual([one, two])
    expect(new Set(seen).size).toBe(2)
    expect(swept.failures).toHaveLength(1)
    expect(swept.failures[0]).toContain(two.id)
  })

  it('reads a problem sentence from the module', () => {
    expect(moveProblemCopy('probe_problem')).toBe('The probe found a problem.')
  })
})

describe('the instance filter on satisfiers', () => {
  it('meets only the clock whose instance key the move names', async () => {
    setActivePackForTest(MILESTONES)
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    const [started] = await clocksForCase(handle.db, ref)
    if (started === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no clock started')
    const { id: _id, ...copy } = started
    await handle.db.insert(clocks).values({ ...copy, instanceKey: 'b' })
    await handle.db.update(clocks).set({ instanceKey: 'a' }).where(eq(clocks.id, started.id))
    const moved = await move(
      handle.db,
      world,
      ref,
      'meet_milestone',
      { milestone: 'a' },
      '2027-01-20',
    )
    expect(moved.ok).toBe(true)
    const rows = await handle.db
      .select({ instanceKey: clocks.instanceKey, status: clocks.status })
      .from(clocks)
      .where(and(eq(clocks.caseKind, 'application'), eq(clocks.caseId, ref.id)))
    expect(rows.sort((x, y) => String(x.instanceKey).localeCompare(String(y.instanceKey)))).toEqual(
      [
        { instanceKey: 'a', status: 'met' },
        { instanceKey: 'b', status: 'running' },
      ],
    )
  })
})
