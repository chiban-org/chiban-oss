import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockPauses } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { XX_CHALLENGE_HOLD_KIND } from '@/test/packs/xx/childLifecycle'
import { XX_HOLD_KINDS } from '@/test/packs/xx/holdKinds'
import { XX_CHALLENGE_LINK, XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookLifecycle'
import { hookPackWith } from '@/test/packs/xx/hookVariants'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const

const CHALLENGE_PAUSES_ANSWER = hookPackWith((r) => r, {
  holdKinds: [...XX_HOLD_KINDS, { ...XX_CHALLENGE_HOLD_KIND, pausesClocks: [XX_HOOK_ANSWER_KEY] }],
})

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let challenge: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, CHALLENGE_PAUSES_ANSWER)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  challenge = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_CHALLENGE_LINK,
      from: challenge,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-02' as CivilDate,
    }),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a child hold racing a parent move that starts a clock', () => {
  it('waits for the parent move and then pauses the clock it started', async () => {
    const gate = heldBeforeCommit(handle.db)
    const opening = hookSteps(gate.db, world).moveOn(parent, 'open_case', '2027-04-05')
    await gate.written
    const filing = hookSteps(handle.db, world).tryMove(challenge, 'file', '2027-04-06', {
      decidedBy: COURT,
    })
    const waited = await blockedOrSettled(handle.db, filing)
    gate.commit()
    await opening
    const filed = await filing
    expect(waited).toBe('blocked')
    expect(filed.ok ? null : filed.error).toBeNull()
    const clock = (await clocksForCase(handle.db, parent)).find(
      (c) => c.ruleKey === XX_HOOK_ANSWER_KEY,
    )
    expect(clock?.status).toBe('stopped')
    const pauses = await handle.db
      .select()
      .from(clockPauses)
      .where(eq(clockPauses.clockId, clock?.id ?? ''))
    expect(pauses).toHaveLength(1)
  })
})
