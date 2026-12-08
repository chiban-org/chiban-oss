import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions, clockAdjustments, clocks } from '@/db/schema'
import { adjustClock } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import {
  XX_CT_CLOCKS,
  XX_CT_MOVES,
  XX_EXTENSION_POOL,
} from '@/test/packs/xx/vocabulary/clockExtensionPools'
import { EXTENSION_DAYS } from '@/test/packs/xx/vocabulary/clockExtensions'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { submitPanelForm } from '@/test/panelForm'
import { err } from '@/types/result'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_EXTENSION_POOL)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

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

async function caseRows() {
  return {
    transitions: await handle.db
      .select()
      .from(caseTransitions)
      .where(eq(caseTransitions.caseId, ref.id)),
    adjustments: await handle.db.select().from(clockAdjustments),
    clocks: await handle.db.select().from(clocks).where(eq(clocks.caseId, ref.id)),
  }
}

async function dueOf(ruleKey: string) {
  const [clock] = await handle.db.select().from(clocks).where(eq(clocks.ruleKey, ruleKey))
  return clock?.currentDue
}

describe('extension pools across chained clocks', () => {
  it('refuses the extension that would pass the pool and writes nothing', async () => {
    expect(await extend(XX_CT_MOVES.hearingStart, 20, '2027-01-20')).toMatchObject({ ok: true })
    expect(await extend(XX_CT_MOVES.hearingClose, 15, '2027-01-21')).toMatchObject({ ok: true })
    expect(await extend(XX_CT_MOVES.decision, 28, '2027-01-22')).toMatchObject({ ok: true })
    const before = await caseRows()
    const refused = await move(
      handle.db,
      world,
      ref,
      XX_CT_MOVES.decision,
      { [EXTENSION_DAYS]: 3 },
      '2027-01-23',
    )
    expect(refused).toEqual(err('payload_invalid'))
    expect(await caseRows()).toEqual(before)
    const { vocabularyProblemCopy } = await import('@/features/lifecycle/vocabulary/index')
    expect(await extend(XX_CT_MOVES.decision, 3, '2027-01-23')).toEqual({
      ok: false,
      error: vocabularyProblemCopy('extension_pool_exhausted'),
    })
    expect(await caseRows()).toEqual(before)
    expect(await extend(XX_CT_MOVES.decision, 2, '2027-01-23')).toMatchObject({ ok: true })
    expect(await dueOf(XX_CT_CLOCKS.decision)).toBe('2027-04-15')
  })

  it('refuses a staff extension past the pool and writes nothing', async () => {
    expect(await extend(XX_CT_MOVES.hearingStart, 20, '2027-01-20')).toMatchObject({ ok: true })
    expect(await extend(XX_CT_MOVES.hearingClose, 15, '2027-01-21')).toMatchObject({ ok: true })
    expect(await extend(XX_CT_MOVES.decision, 30, '2027-01-22')).toMatchObject({ ok: true })
    const [decision] = await handle.db
      .select()
      .from(clocks)
      .where(eq(clocks.ruleKey, XX_CT_CLOCKS.decision))
    const before = await caseRows()
    const staffExtension = await adjustClock(
      handle.db,
      world.staff,
      {
        clockId: decision?.id ?? '',
        kind: 'extension',
        days: 1,
        reason: 'The applicant asked for one more day.',
        applicantConsent: true,
      },
      new AbortController().signal,
    )
    expect(staffExtension).toEqual(err('extension_pool_exhausted'))
    expect(await caseRows()).toEqual(before)
  })
})
