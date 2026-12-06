import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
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
const steps = () => hookSteps(handle.db, world)

async function grantId(): Promise<string> {
  const moves = await caseTransitionsFor(handle.db, parent)
  return moves.find((m) => m.transitionKey === 'grant')?.id ?? ''
}

async function challengeOfGrant(): Promise<CaseRef> {
  const made = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
  const target = await grantId()
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_CHALLENGE_LINK,
      from: made,
      to: parent,
      targetTransitionId: target,
      createdOn: '2027-04-15' as CivilDate,
    }),
  )
  return made
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  await steps().moveOn(parent, 'grant', '2027-04-14')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a challenge that targets the grant itself', () => {
  it('lets its own sustained ruling supersede the grant it challenges', async () => {
    const challenge = await challengeOfGrant()
    await steps().moveOn(challenge, 'file', '2027-05-01', { decidedBy: COURT })
    const sustained = await steps().tryMove(challenge, 'sustain', '2027-05-21', {
      decidedBy: COURT,
    })
    expect(sustained.ok ? null : sustained.error).toBeNull()
    expect(await steps().rowOf(parent)).toMatchObject({ state: 'refused' })
    const moves = await steps().movesOf(parent)
    expect(moves.find((m) => m.transitionKey === 'grant')?.supersededBy).toEqual(expect.any(String))
  })

  it('still refuses the ruling while a second challenge of the same grant is open', async () => {
    const first = await challengeOfGrant()
    await challengeOfGrant()
    await steps().moveOn(first, 'file', '2027-05-01', { decidedBy: COURT })
    const sustained = await steps().tryMove(first, 'sustain', '2027-05-21', { decidedBy: COURT })
    expect(sustained.ok ? null : sustained.error).toBe('effect_failed')
    expect(await steps().rowOf(parent)).toMatchObject({ state: 'granted' })
  })

  it('still refuses a direct reversal of the grant while the challenge is open', async () => {
    await challengeOfGrant()
    const reversed = await steps().tryMove(parent, 'court_reverse', '2027-05-21', {
      decidedBy: COURT,
    })
    expect(reversed.ok ? null : reversed.error).toBe('effect_failed')
  })
})
