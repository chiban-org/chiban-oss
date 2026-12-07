import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ActionResult } from '@/server/actionRunner'
import { setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldHelpers, type HoldWorld, holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import { LATE_CLOCK, useLateClock } from '@/test/lateClock'
import { XX_CURE, XX_DEVELOPMENT_HOLD } from '@/test/packs/xx/cure'
import { postAction } from '@/test/panelForm'
import {
  releaseDevelopmentHoldAction,
  revokeUnderHoldAction,
  suspendUnderHoldAction,
} from './holdActions'

const signal = new AbortController().signal
useLateClock()

let handle: TestDb
let world: HoldWorld
let hold: HoldHelpers

beforeEach(async () => {
  handle = await makeTestDb()
  const permit = await setupPermitWorld(handle.db)
  setActivePackForTest(XX_CURE)
  world = await setupHoldWorld(handle.db, permit, ['xx.bp.decision', 'xx.appeal.suspension'])
  hold = holdHelpers(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function post(
  action: (formData: FormData) => Promise<ActionResult>,
  entries: Record<string, string>,
): Promise<ActionResult> {
  const result = await postAction(handle.db, world.permit.staff, action, entries, LATE_CLOCK)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(LATE_CLOCK)
  return result
}

async function pinnedPermit(): Promise<CaseRef> {
  const id = await hold.issuedPermit()
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  expect(row?.lifecycleKey).toBe('xx.permit')
  return { kind: 'application', id }
}

async function movesOf(target: CaseRef) {
  return (await caseTransitionsFor(handle.db, target)).map((m) => [m.transitionKey, m.effectiveOn])
}

async function rowOf(target: CaseRef) {
  const [row] = await handle.db
    .select({ state: applications.state, closureReason: applications.closureReason })
    .from(applications)
    .where(eq(applications.id, target.id))
  return row
}

describe('the hold actions on a pinned permit', () => {
  it('holds the permit under the development hold and releases it with the hold', async () => {
    const permit = await pinnedPermit()
    const { holdId, findingId } = await hold.heldCase()
    const entries = { holdId, applicationId: permit.id, actedOn: '2027-03-13' }
    expect(await post(suspendUnderHoldAction, entries)).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toMatchObject({ state: 'issued' })
    expect((await activeHolds(handle.db, permit)).map((h) => h.holdKind)).toEqual([
      XX_DEVELOPMENT_HOLD,
    ])
    const corrected = await markFindingCorrected(
      handle.db,
      world.permit.staff,
      { findingId, correctedOn: '2027-03-25', note: 'The shoreland strip was replanted.' },
      signal,
    )
    expect(corrected.ok).toBe(true)
    expect(
      await post(releaseDevelopmentHoldAction, { holdId, releasedOn: '2027-03-30' }),
    ).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toMatchObject({ state: 'issued' })
    expect(await activeHolds(handle.db, permit)).toEqual([])
    expect(await movesOf(permit)).toEqual([])
  })

  it('revokes the permit under the hold', async () => {
    const permit = await pinnedPermit()
    const { holdId } = await hold.heldCase()
    const entries = { holdId, applicationId: permit.id, actedOn: '2027-03-13' }
    expect(await post(revokeUnderHoldAction, entries)).toMatchObject({ ok: true })
    expect(await rowOf(permit)).toEqual({ state: 'closed', closureReason: 'revoked_under_hold' })
    expect(await movesOf(permit)).toEqual([['revoke', '2027-03-13']])
  })
})
