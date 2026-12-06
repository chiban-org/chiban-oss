import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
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

describe('record_lapse', () => {
  it('lapses only once the clock has run out, dated its due date', async () => {
    const early = await steps().tryMove(app, 'lapse', '2027-03-16', { now: at('2027-03-16') })
    expect(early.ok ? null : early.error).toBe('payload_invalid')
    const late = await steps().tryMove(app, 'lapse', '2027-03-16', { now: at('2027-03-17') })
    expect(late.ok).toBe(true)
    expect(await steps().clockOf(app, XX_HOOK_ANSWER_KEY)).toMatchObject({ status: 'lapsed' })
  })

  it('refuses a lapse dated other than the due date', async () => {
    const moved = await steps().tryMove(app, 'lapse', '2027-03-17', { now: at('2027-03-17') })
    expect(moved.ok ? null : moved.error).toBe('payload_invalid')
  })

  it('refuses a lapse when the clock was waived', async () => {
    const [clock] = await clocksForCase(handle.db, app)
    await adjustClock(
      handle.db,
      world.staff,
      { clockId: clock?.id ?? '', kind: 'waiver', reason: 'Applicant waived the deadline.' },
      signal,
    )
    const moved = await steps().tryMove(app, 'lapse', '2027-03-16', { now: at('2027-03-17') })
    expect(moved.ok ? null : moved.error).toBe('payload_invalid')
  })
})
