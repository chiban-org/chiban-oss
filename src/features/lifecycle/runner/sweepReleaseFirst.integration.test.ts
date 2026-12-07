import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sweepEachCaseOnItsOwn } from '@/features/lifecycle/runner/sweep'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { appRef, atDay, type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { XX_HM } from '@/test/packs/xx/holdKinds'
import { XX_HOLD_MODEL_PACK } from '@/test/packs/xx/holdModel'
import type { CivilDate } from '@/types/civilDate'

const PAUSED_ANSWER: StatePack = {
  ...XX_HOLD_MODEL_PACK,
  manifest: {
    ...XX_HOLD_MODEL_PACK.manifest,
    holdKinds: (XX_HOLD_MODEL_PACK.manifest.holdKinds ?? []).map((k) =>
      k.key === XX_HM.firstWait ? { ...k, pausesClocks: [XX_HM.answer] } : k,
    ),
  },
}

const SWEPT_ON = '2027-06-01'

let handle: TestDb
let w: HoldModelWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db, PAUSED_ANSWER)
  app = await w.open()
  await w.moveOn(app, 'start_answer', '2027-04-01')
  await w.moveOn(app, 'start_waits', '2027-04-05')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function answerLapsed(): Promise<{ status: string; lapsedBy: boolean }> {
  const moves = (await caseTransitionsFor(handle.db, appRef(app))).map((t) => t.transitionKey)
  return {
    status: (await w.clockOf(app, XX_HM.answer)).status,
    lapsedBy: moves.includes('answer_lapses'),
  }
}

describe('a sweep that releases a hold and so resumes a clock already past due', () => {
  it('fires the resumed clock in the same sweep', async () => {
    expect((await w.clockOf(app, XX_HM.answer)).status).toBe('stopped')
    await w.sweepInOwnTransaction(SWEPT_ON)
    expect(await answerLapsed()).toEqual({ status: 'lapsed', lapsedBy: true })
  })

  it('fires the resumed clock when the daily job sweeps the case on its own', async () => {
    await sweepEachCaseOnItsOwn(
      handle.db,
      SWEPT_ON as CivilDate,
      new AbortController().signal,
      atDay(SWEPT_ON),
    )
    expect(await answerLapsed()).toEqual({ status: 'lapsed', lapsedBy: true })
  })
})
