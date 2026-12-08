import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  move,
  openSiteReview,
  setupLifecycleWorld,
  sweep,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import {
  EXTENSION_DAYS,
  XX_EXTENSION_KINDS,
  XX_EXTENSION_MOVES,
} from '@/test/packs/xx/vocabulary/clockExtensions'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_EXTENSION_KINDS)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decisionClock() {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(eq(clocks.ruleKey, XX_SR_DECISION_KEY))
  return clock
}

async function adjustments() {
  const clock = await decisionClock()
  return await handle.db
    .select()
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clock?.id ?? ''))
}

async function copyOf(code: string): Promise<string | undefined> {
  const { vocabularyProblemCopy } = await import('@/features/lifecycle/vocabulary/index')
  return vocabularyProblemCopy(code)
}

async function extend(moveKey: string, days: number, on: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    moveKey,
    { acted_on: on, [EXTENSION_DAYS]: String(days) },
    at16(on),
  )
}

describe('extend_clock with extension kinds', () => {
  it('starts the site review decision clock due 2027-02-15', async () =>
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-02-15', status: 'running' }))

  it('applies each kind with its own unit and cap, and refuses a capped one', async () => {
    expect(await extend(XX_EXTENSION_MOVES.board, 30, '2027-01-20')).toMatchObject({ ok: true })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-03-17' })
    expect(await extend(XX_EXTENSION_MOVES.businessDays, 10, '2027-01-21')).toMatchObject({
      ok: true,
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-03-31' })
    expect(await extend(XX_EXTENSION_MOVES.applicant, 198, '2027-01-22')).toMatchObject({
      ok: true,
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-10-15' })
    const before = await adjustments()
    expect(await extend(XX_EXTENSION_MOVES.applicant, 18, '2027-01-23')).toEqual({
      ok: false,
      error: await copyOf('extension_cap_exceeded'),
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-10-15' })
    expect(await adjustments()).toEqual(before)
    expect(before.map((a) => [a.kind, a.extensionKind, a.days, a.newDue])).toEqual([
      ['extension', 'board_good_cause', 30, '2027-03-17'],
      ['extension', 'staff_business_days', 10, '2027-03-31'],
      ['extension', 'applicant_request', 198, '2027-10-15'],
    ])
  })

  it('refuses a second extension of a kind capped at one', async () => {
    expect(await extend(XX_EXTENSION_MOVES.board, 30, '2027-01-20')).toMatchObject({ ok: true })
    expect(await extend(XX_EXTENSION_MOVES.board, 5, '2027-01-21')).toEqual({
      ok: false,
      error: await copyOf('extension_cap_exceeded'),
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-03-17' })
  })

  it('accepts an uncapped kind three times in a row', async () => {
    for (const on of ['2027-01-20', '2027-01-21', '2027-01-22']) {
      expect(await extend(XX_EXTENSION_MOVES.uncapped, 2, on)).toMatchObject({ ok: true })
    }
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-02-21' })
    expect((await adjustments()).map((a) => a.extensionKind)).toEqual([
      'agreed_extension',
      'agreed_extension',
      'agreed_extension',
    ])
  })

  it('stops the grant by silence once a kind switches the consequence off', async () => {
    expect(await extend(XX_EXTENSION_MOVES.silenceOff, 5, '2027-01-20')).toMatchObject({
      ok: true,
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-02-20' })
    expect(await adjustments()).toEqual([
      expect.objectContaining({ extensionKind: 'waives_silence', switchesOffConsequence: true }),
    ])
    expect(await sweep(handle.db, '2027-02-21')).toEqual({
      fired: [],
      noOutcome: [caseLabel(ref)],
      feesDeferred: [],
      failures: [],
    })
    expect((await transitionRows(handle.db, ref)).map((t) => t[0])).not.toContain(
      'grant_by_silence',
    )
    expect(await decisionClock()).toMatchObject({ status: 'overdue' })
  })

  it('still grants by silence after an extension that leaves the consequence on', async () => {
    expect(await extend(XX_EXTENSION_MOVES.uncapped, 5, '2027-01-20')).toMatchObject({ ok: true })
    expect((await sweep(handle.db, '2027-02-21')).fired).toHaveLength(1)
  })
})
