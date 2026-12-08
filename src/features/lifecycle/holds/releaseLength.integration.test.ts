import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  move,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import {
  XX_RELEASE_LENGTH,
  XX_RELEASE_LENGTH_WITHOUT_IF_OPEN,
  XX_RELEASE_REASON,
} from '@/test/packs/xx/vocabulary/clockEventsRelease'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

async function open(pack: StatePack): Promise<void> {
  world = await setupLifecycleWorld(handle.db, pack)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')).toMatchObject({ ok: true })
}

async function record(transitionKey: string, on: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    transitionKey,
    { acted_on: on },
    at16(on),
  )
}

async function decisionClock() {
  const found = (await clocksForCase(handle.db, ref)).find((c) => c.ruleKey === XX_SR_DECISION_KEY)
  if (found === undefined) throw new TypeError('no decision clock')
  return found
}

async function adjustmentsOf(clockId: string) {
  return await handle.db
    .select({
      kind: clockAdjustments.kind,
      days: clockAdjustments.days,
      reason: clockAdjustments.reason,
    })
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clockId))
    .orderBy(asc(clockAdjustments.createdAt))
}

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a hold release that adds a fixed length (Vellmora Permit Act 25)', () => {
  it('adds the days after the union of spans when it is the last hold on the clock', async () => {
    await open(XX_RELEASE_LENGTH)
    expect((await decisionClock()).currentDue).toBe('2027-02-15')
    expect(await record('send_deficiency', '2027-02-01')).toMatchObject({ ok: true })
    expect(await record('cure_deficiency', '2027-02-19')).toMatchObject({ ok: true })
    const clock = await decisionClock()
    expect(clock).toMatchObject({ status: 'running', currentDue: '2027-03-15' })
    const adjustments = await adjustmentsOf(clock.id)
    expect(adjustments.map((a) => [a.kind, a.days])).toEqual([
      ['tolling', 18],
      ['tolling', 10],
    ])
    expect(adjustments[1]?.reason).toBe(XX_RELEASE_REASON)
  })

  it('adds nothing while another hold still pauses the clock', async () => {
    await open(XX_RELEASE_LENGTH)
    expect(await record('send_deficiency', '2027-02-01')).toMatchObject({ ok: true })
    expect(await record('start_survey_wait', '2027-02-05')).toMatchObject({ ok: true })
    expect(await record('cure_deficiency', '2027-02-19')).toMatchObject({ ok: true })
    expect(await decisionClock()).toMatchObject({ status: 'stopped', currentDue: '2027-02-15' })
    expect(await record('end_survey_wait', '2027-02-26')).toMatchObject({ ok: true })
    const clock = await decisionClock()
    expect(clock).toMatchObject({ status: 'running', currentDue: '2027-03-12' })
    expect((await adjustmentsOf(clock.id)).map((a) => [a.kind, a.days])).toEqual([['tolling', 25]])
  })

  it('keeps refusing the release without ifOpen while another hold pauses the clock', async () => {
    await open(XX_RELEASE_LENGTH_WITHOUT_IF_OPEN)
    expect(await record('send_deficiency', '2027-02-01')).toMatchObject({ ok: true })
    expect(await record('start_survey_wait', '2027-02-05')).toMatchObject({ ok: true })
    const { moveRefusal } = await import('@/features/lifecycle/panel/moveRefusals')
    expect(await record('cure_deficiency', '2027-02-19')).toEqual({
      ok: false,
      error: moveRefusal('effect_failed', undefined),
    })
  })
})
