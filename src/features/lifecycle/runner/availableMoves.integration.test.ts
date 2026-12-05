import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  makeSiteReview,
  move,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import {
  DECIDE_AFTER_SILENCE,
  DECIDE_AFTER_SILENCE_GUARD,
} from '@/test/packs/xx/runnerEdgeVariants'
import { EXTENSIONS_ON } from '@/test/packs/xx/runnerVariants'
import { staffActor } from '@/test/parcels'
import { availableMoves } from './availableMoves'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function availableUnder(pack: StatePack, now?: Date) {
  setActivePackForTest(pack)
  return await availableMoves(handle.db, ref, world.staff, signal, now)
}

describe('the moves a viewer may make', () => {
  it('lists the moves staff may make now with their forms', async () => {
    const moves = await availableMoves(handle.db, ref, world.staff, signal)
    expect(moves.map((m) => m.transitionKey)).toEqual(['decide', 'abandon'])
    expect(moves[0]).toMatchObject({ stepType: 'body_vote', outcomes: ['grant', 'deny'] })
    expect(moves[0]!.fields.map((f) => f.key)).toContain('votes_for')
  })

  it('shows the switched move once the town default allows it', async () =>
    expect((await availableUnder(EXTENSIONS_ON)).map((m) => m.transitionKey)).toEqual([
      'decide',
      'extend_review',
      'abandon',
    ]))

  it('gives each move its admissible date range', async () => {
    const moves = await availableMoves(
      handle.db,
      ref,
      world.staff,
      signal,
      new Date('2027-02-20T16:00:00Z'),
    )
    expect(moves[0]).toMatchObject({
      dateKey: 'voted_on',
      earliestOn: '2027-01-15',
      latestOn: '2027-02-20',
      conditional: false,
    })
  })

  it('keeps a conditional move listed while its guard is false', async () => {
    setActivePackForTest(DECIDE_AFTER_SILENCE)
    const ctx = await loadFactContext(handle.db, ref, signal)
    expect(evaluateCondition(ctx, DECIDE_AFTER_SILENCE_GUARD)).toBe(false)
    expect(
      (await availableUnder(DECIDE_AFTER_SILENCE)).find((m) => m.transitionKey === 'decide'),
    ).toMatchObject({ conditional: true })
  })

  it('shows a party only the applicant moves, and a draft nothing', async () => {
    const stranger = await staffActor(handle.db, 'applicant')
    const draft: CaseRef = {
      kind: 'application',
      id: (await makeSiteReview(handle.db, world)).applicationId,
    }
    expect(
      (await availableMoves(handle.db, ref, world.applicant, signal)).map((m) => m.transitionKey),
    ).toEqual(['abandon'])
    expect(await availableMoves(handle.db, ref, stranger, signal)).toEqual([])
    expect(await availableMoves(handle.db, draft, world.staff, signal)).toEqual([])
  })
})
