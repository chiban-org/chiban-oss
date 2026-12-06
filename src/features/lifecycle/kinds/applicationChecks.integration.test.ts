import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { assignReviewer } from '@/features/reviews/assignments'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldHelpers, holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import { XX_APP_LIFECYCLES } from '@/test/packs/xx/appLifecycles'
import { XX_CURE } from '@/test/packs/xx/cure'
import { xxPackWith } from '@/test/packs/xx/variants'
import { staffActor } from '@/test/parcels'

const CURE_LIFECYCLES = xxPackWith({
  manifest: { ...XX_APP_LIFECYCLES.manifest, rules: XX_CURE.manifest.rules },
  pack: { ruleAreas: [{ title: 'All rules', rules: XX_CURE.manifest.rules }] },
})

const BOARD_VOTE = {
  motion: 'Approve the variance.',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
}

let handle: TestDb
let world: AppLifecycleWorld
let mover: ReturnType<typeof applicationMover>
let hold: HoldHelpers
let clerkOnly: Actor
let inspector: Actor
let permitIssuer: Actor
let boardClerk: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, CURE_LIFECYCLES)
  mover = applicationMover(handle.db, world)
  hold = holdHelpers(handle.db, await setupHoldWorld(handle.db, world))
  clerkOnly = await staffActor(handle.db, 'admin')
  boardClerk = clerkOnly
  inspector = await staffActor(handle.db, 'inspector')
  permitIssuer = await staffActor(handle.db, 'plumbing_inspector')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const issue = (id: string, actor: Actor | typeof SYSTEM_ACTOR) =>
  mover.move(id, actor, { purpose: 'issue', coreTarget: 'issued' })
const close = (id: string, actor: Actor) =>
  mover.move(id, actor, {
    purpose: 'close',
    coreTarget: 'closed',
    closureReason: 'final_inspection_passed',
  })
const decide = (id: string, actor: Actor, outcome: string) =>
  mover.move(id, actor, { purpose: 'decide', coreTarget: 'decided', outcome })
const errorOf = (r: { ok: boolean; error?: unknown }) => (r.ok ? null : r.error)

describe('the application hook checks before a runner move', () => {
  it('refuses an issue by a user without permit.issue for the classification', async () =>
    expect(errorOf(await issue(await mover.made('decided'), clerkOnly))).toBe('forbidden'))

  it('lets an inspector close a permit', async () =>
    expect((await close(await mover.made('issued'), inspector)).ok).toBe(true))

  it('needs board.record to decide a board case', async () => {
    const board = await mover.made('under_review', 'VAR')
    const body = { decidedBy: { kind: 'body', boardId: world.reviewPanelId } } as const
    const decideBoard = (actor: Actor) =>
      mover.move(board, actor, {
        purpose: 'decide',
        coreTarget: 'decided',
        outcome: 'approved',
        payload: BOARD_VOTE,
        ...body,
      })
    expect(errorOf(await decideBoard(permitIssuer))).toBe('forbidden')
    expect((await decideBoard(boardClerk)).ok).toBe(true)
  })

  it('refuses issuing while a development hold blocks the parcel', async () => {
    const permit = await mover.made('decided')
    await hold.heldCase()
    expect(errorOf(await issue(permit, world.staff))).toBe('parcel_held')
  })

  it('returns the gate detail when blocking conditions are unmet', async () => {
    const permit = await mover.made('decided')
    await mover.addCondition(permit, world.staff.userId, 'Fence the pool.')
    expect(errorOf(await issue(permit, world.staff))).toEqual({
      gateBlocked: expect.arrayContaining([
        expect.objectContaining({ key: 'conditions.blocking_met', effective: 'blocked' }),
      ]),
    })
  })

  it('refuses a decision while an assigned review is not signed off', async () => {
    const permit = await mover.made('under_review')
    await assignReviewer(
      handle.db,
      world.staff,
      { applicationId: permit, reviewerUserId: world.reviewer.userId },
      new AbortController().signal,
    )
    expect(errorOf(await decide(permit, world.staff, 'approved'))).toEqual({
      gateBlocked: expect.arrayContaining([
        expect.objectContaining({ key: 'reviews.signed_off', effective: 'blocked' }),
      ]),
    })
  })

  it('skips gates when resuming a suspended permit', async () => {
    const permit = await mover.made('issued')
    await mover.move(permit, SYSTEM_ACTOR, { purpose: 'suspend', coreTarget: 'suspended' })
    await mover.addCondition(permit, world.staff.userId, 'Fence the pool.')
    const resumed = await mover.move(permit, SYSTEM_ACTOR, {
      purpose: 'resume',
      coreTarget: 'issued',
    })
    expect(resumed.ok).toBe(true)
  })

  it('refuses a person suspending or resuming without a hold id', async () => {
    const permit = await mover.made('issued')
    const suspended = await mover.move(permit, world.staff, {
      purpose: 'suspend',
      coreTarget: 'suspended',
    })
    expect(errorOf(suspended)).toBe('forbidden')
    await mover.move(permit, SYSTEM_ACTOR, { purpose: 'suspend', coreTarget: 'suspended' })
    const resumed = await mover.move(permit, world.staff, {
      purpose: 'resume',
      coreTarget: 'issued',
    })
    expect(errorOf(resumed)).toBe('forbidden')
  })

  it('refuses closing a suspended permit without the hold while the hold suspends it', async () => {
    const permit = await mover.made('issued')
    const { holdId } = await hold.heldCase()
    expect((await mover.suspendUnderHold(permit, holdId, world.staff)).ok).toBe(true)
    expect(errorOf(await close(permit, world.staff))).toBe('held_suspension')
  })

  it('still runs no gate on a core move between two active states', async () => {
    const core = await mover.made('issued', 'BP', true)
    await mover.addCondition(core, world.staff.userId, 'Fence the pool.')
    const suspended = await mover.move(core, SYSTEM_ACTOR, {
      purpose: 'suspend',
      coreTarget: 'suspended',
    })
    expect(suspended.ok).toBe(true)
  })
})
