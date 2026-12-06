import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookLifecycle'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: LifecycleWorld
let app: CaseRef
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  app = await openHookCase(handle.db, world, '2027-02-14')
  await steps().moveOn(app, 'open_case', '2027-02-14')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('record_lapse racing a waiver', () => {
  it('waits for a waiver in flight and then refuses the lapse on the waived clock', async () => {
    const [clock] = await clocksForCase(handle.db, app)
    const gate = heldBeforeCommit(handle.db)
    const waiving = adjustClock(
      gate.db,
      world.staff,
      { clockId: clock?.id ?? '', kind: 'waiver', reason: 'Applicant waived the deadline.' },
      signal,
    )
    await gate.written
    const lapsing = steps().tryMove(app, 'lapse', '2027-03-16', { now: at('2027-03-17') })
    const waited = await blockedOrSettled(handle.db, lapsing)
    gate.commit()
    const waived = await waiving
    const lapsed = await lapsing
    expect(waited).toBe('blocked')
    expect(waived.ok).toBe(true)
    expect(lapsed.ok ? null : lapsed.error).toBe('payload_invalid')
    expect(await steps().clockOf(app, XX_HOOK_ANSWER_KEY)).toMatchObject({ status: 'stopped' })
  })
})
