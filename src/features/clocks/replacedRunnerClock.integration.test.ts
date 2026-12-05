import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recomputeClockLength } from '@/features/clocks/recomputeForDetermination'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  applyRuleTransition,
  previewRuleTransition,
  type RuleTransition,
} from '@/features/packs/ruleTransitions'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  move,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { DECISION_V2_BY_SWITCH } from '@/test/packs/xx/runnerEdgeVariants'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system', job: 'rules:migrate' } as const
const TO_V2: RuleTransition = {
  id: 'xx-decision-v2',
  ruleKey: XX_SR_DECISION_KEY,
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch',
  reason: 'Decision length now follows the silence switch',
}
const vote = (outcome: string, on: string) => ({
  outcome,
  voted_on: on,
  motion: 'Move',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
})

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
  await move(handle.db, world, ref, 'decide', vote('grant', '2027-02-10'), '2027-02-10')
  await move(handle.db, world, ref, 'reconsider', vote('reopen', '2027-03-01'), '2027-03-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openDecisionClock() {
  const open = (await clocksForCase(handle.db, ref)).filter(
    (c) => c.ruleKey === XX_SR_DECISION_KEY && c.status === 'running',
  )
  expect(open).toHaveLength(1)
  return open[0]!
}

async function abandonAndRead(clockId: string) {
  const moved = await moveBy(
    handle.db,
    world,
    { recordedBy: world.applicant, decidedBy: { kind: 'reserved', actor: 'applicant' } },
    { ref, transitionKey: 'abandon', payload: {}, effectiveOn: '2027-03-05' },
  )
  expect(moved.ok).toBe(true)
  return (await clocksForCase(handle.db, ref)).find((c) => c.id === clockId)
}

describe('a reopened runner clock replaced by a recompute', () => {
  it('keeps its decision cycle and its case facts across a rule version switch', async () => {
    const reopened = await openDecisionClock()
    setActivePackForTest(DECISION_V2_BY_SWITCH)
    const previewed = await previewRuleTransition(
      handle.db,
      TO_V2,
      '2027-03-02' as CivilDate,
      signal,
    )
    expect(await applyRuleTransition(handle.db, SYSTEM, TO_V2, signal)).toEqual(ok({ affected: 1 }))
    const replaced = await openDecisionClock()
    expect(previewed.affected.map((r) => r.newDue)).toEqual([replaced.computedDue])
    expect(replaced).toMatchObject({
      ruleVersion: 2,
      startedByEventSeq: reopened.startedByEventSeq,
      lengthValue: 45,
    })
    expect(await abandonAndRead(replaced.id)).toMatchObject({ status: 'stopped', metOn: null })
  })

  it('keeps its decision cycle across a determination recompute', async () => {
    const reopened = await openDecisionClock()
    const moved = await handle.db.transaction((tx) =>
      recomputeClockLength(
        tx,
        { ...reopened, computedDue: '2027-03-30', currentDue: '2027-03-30' },
        'determination_recorded',
        signal,
      ),
    )
    expect(moved).not.toBeNull()
    const replaced = await openDecisionClock()
    expect(replaced.startedByEventSeq).toBe(reopened.startedByEventSeq)
    expect(await abandonAndRead(replaced.id)).toMatchObject({ status: 'stopped', metOn: null })
  })
})
