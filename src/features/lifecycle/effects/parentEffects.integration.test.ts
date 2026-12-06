import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_CHALLENGE_LINK, XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let challengeA: CaseRef
let challengeB: CaseRef
const steps = () => hookSteps(handle.db, world)

async function challenge(): Promise<CaseRef> {
  const made = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_CHALLENGE_LINK,
      from: made,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-15' as CivilDate,
    }),
  )
  return made
}

const childMove = (ref: CaseRef, key: string, date: string) =>
  steps().moveOn(ref, key, date, { decidedBy: COURT })

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  await steps().moveOn(parent, 'grant', '2027-04-14')
  challengeA = await challenge()
  challengeB = await challenge()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const holdSources = async () => (await activeHolds(handle.db, parent)).map((h) => h.sourceId)

describe('parent and sibling effects', () => {
  it('suspends and resumes the parent through a hold, two challenges holding one parent', async () => {
    await childMove(challengeA, 'file', '2027-05-01')
    await childMove(challengeB, 'file', '2027-05-05')
    expect(await holdSources()).toEqual([challengeA.id, challengeB.id])
    await childMove(challengeA, 'uphold', '2027-05-21')
    expect(await holdSources()).toEqual([challengeB.id])
  })

  it('reverses the parent outcome when a challenge is sustained', async () => {
    await childMove(challengeA, 'file', '2027-05-01')
    await childMove(challengeA, 'sustain', '2027-05-21')
    expect(await steps().rowOf(parent)).toMatchObject({ state: 'refused' })
    const moves = await steps().movesOf(parent)
    expect(moves.find((m) => m.transitionKey === 'grant')?.supersededBy).toEqual(expect.any(String))
    expect(moves).toContainEqual(
      expect.objectContaining({
        transitionKey: 'court_reverse',
        decidedBy: { kind: 'reserved', actor: 'court' },
        recordedBy: null,
      }),
    )
  })

  it('copies the court ruling to a parent move that records a ruling', async () => {
    const ruling = {
      outcome: 'reversed',
      ruled_on: '2027-05-21',
      court: 'Vellmora Court',
      docket: 'D-14',
    }
    await childMove(challengeA, 'file', '2027-05-01')
    await steps().moveOn(challengeA, 'rule_sustain', '2027-05-21', {
      decidedBy: COURT,
      payload: ruling,
    })
    expect(await steps().rowOf(parent)).toMatchObject({ state: 'refused' })
    const moves = await caseTransitionsFor(handle.db, parent)
    expect(moves.find((m) => m.transitionKey === 'court_ruled')).toMatchObject({
      payload: ruling,
      outcome: 'reversed',
      effectiveOn: '2027-05-21',
    })
  })

  it('remands the parent to review', async () => {
    await childMove(challengeA, 'remand', '2027-05-21')
    expect(await steps().rowOf(parent)).toMatchObject({ state: 'open' })
  })

  it('closes the open siblings', async () => {
    await steps().moveOn(parent, 'withdraw_all', '2027-05-01')
    expect([
      (await steps().rowOf(challengeA))?.state,
      (await steps().rowOf(challengeB))?.state,
    ]).toEqual(['withdrawn', 'withdrawn'])
  })
})
