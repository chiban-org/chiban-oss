import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps, publishUnpricedApprovalFee } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_CERTIFICATE_KEY, XX_HOOK_WINDOW_KEY } from '@/test/packs/xx/hookLifecycle'

const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: LifecycleWorld
let app: CaseRef
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the application hook', () => {
  describe('on a freshly opened case', () => {
    beforeEach(async () => {
      app = await openHookCase(handle.db, world, '2027-04-01')
    })

    it('writes the category and the first onEntry substep on entry, and leaves an unmarked substep unset', async () => {
      await steps().moveOn(app, 'grant', '2027-04-14')
      expect(await steps().rowOf(app)).toMatchObject({
        state: 'granted',
        stateCategory: 'decided',
        substep: 'recorded',
        decidedOn: '2027-04-14',
      })
    })

    it('keeps running the window a refusal starts, notifies the parties and applies the denial series', async () => {
      await steps().moveOn(app, 'refuse', '2027-04-14')
      expect(await steps().clockRows(app, XX_HOOK_WINDOW_KEY)).toEqual([
        { startDate: '2027-04-14', currentDue: '2027-05-14', status: 'running' },
      ])
      expect(await steps().queuedEvents(app)).toContain('application_denied')
      expect(await steps().recordEventKinds(app)).toContain('application_denied')
    })

    it('undoes the denial series on reconsideration and restarts only unheld, unwaived clocks', async () => {
      await steps().moveOn(app, 'refuse', '2027-04-14')
      await steps().moveOn(app, 'reconsider', '2027-04-20')
      expect(await steps().recordEventKinds(app)).not.toContain('application_denied')
      expect(await steps().rowOf(app)).toMatchObject({ state: 'open', decidedOn: null })
      expect(await steps().stoppedWithoutWaiverOrPause(app)).toEqual([])
    })

    it('stores the closure reason and the withdrawal series', async () => {
      await steps().moveOn(app, 'grant', '2027-04-14')
      await steps().moveOn(app, 'close', '2027-05-15')
      expect(await steps().rowOf(app)).toMatchObject({
        state: 'closed',
        closureReason: 'final_action',
      })
      const other = await openHookCase(handle.db, world, '2027-04-01')
      await steps().moveOn(other, 'withdraw', '2027-04-14')
      expect(await steps().recordEventKinds(other)).toContain('application_withdrawn')
    })

    it('starts the restriction certificate clock from the move outcome', async () => {
      await steps().moveOn(app, 'grant_with_conditions', '2027-04-14', {
        payload: {
          outcome: 'approved_with_conditions',
          motion: 'Approve with conditions.',
          votes_for: 3,
          votes_against: 0,
          votes_abstain: 0,
          votes_recused: 0,
        },
      })
      expect(await steps().clockRows(app, XX_HOOK_CERTIFICATE_KEY)).toEqual([
        { startDate: '2027-04-14', currentDue: '2027-05-14', status: 'running' },
      ])
    })
  })

  it('refuses a staff grant when an approval fee cannot be priced', async () => {
    await publishUnpricedApprovalFee(handle.db, world)
    app = await openHookCase(handle.db, world, '2027-04-01')
    const moved = await steps().tryMove(app, 'grant', '2027-04-14', { now: at('2027-04-14') })
    expect(moved.ok ? null : moved.error).toBe('effect_failed')
  })

  it('defers the fee for a grant by operation of law and stamps the fired date', async () => {
    const fired = await steps().fireByLaw('by_law_grant', '2027-04-14', {
      withUnpricedApprovalFee: true,
    })
    expect(await steps().rowOf(fired.ref)).toMatchObject({
      state: 'granted_by_law',
      decidedOn: '2027-04-15',
    })
    expect(await steps().auditActions(fired.ref)).toContain('fees.assessment_deferred')
  })

  it('keeps the stored dates when the sweep runs late', async () => {
    const fired = await steps().fireByLaw('by_law_grant', '2027-04-14', { runOn: '2027-04-20' })
    const moves = (await steps().movesOf(fired.ref)).filter(
      (m) => m.transitionKey === 'by_law_grant',
    )
    expect(moves).toEqual([
      expect.objectContaining({
        effectiveOn: '2027-04-14',
        firedOn: '2027-04-15',
        recordedOn: '2027-04-20',
      }),
    ])
    expect(await steps().clockRows(fired.ref, XX_HOOK_WINDOW_KEY)).toEqual([
      { startDate: '2027-04-14', currentDue: '2027-05-14', status: 'running' },
    ])
    expect(await steps().rowOf(fired.ref)).toMatchObject({ decidedOn: '2027-04-15' })
  })
})
