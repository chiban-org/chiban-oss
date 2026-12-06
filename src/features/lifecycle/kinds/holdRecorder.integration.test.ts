import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { roleCapabilities } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover } from '@/test/applicationMoveWorld'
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

let handle: TestDb
let world: AppLifecycleWorld
let mover: ReturnType<typeof applicationMover>
let hold: HoldHelpers
let issuerWithoutEnforcement: Actor
let enforcementOfficer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, CURE_LIFECYCLES)
  mover = applicationMover(handle.db, world)
  hold = holdHelpers(handle.db, await setupHoldWorld(handle.db, world))
  issuerWithoutEnforcement = await staffActor(handle.db, 'plumbing_inspector')
  await handle.db
    .delete(roleCapabilities)
    .where(
      and(
        eq(roleCapabilities.role, 'plumbing_inspector'),
        eq(roleCapabilities.capability, 'enforcement.manage'),
      ),
    )
  enforcementOfficer = await staffActor(handle.db, 'inspector')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const errorOf = (r: { ok: boolean; error?: unknown }) => (r.ok ? null : r.error)

describe('a move carrying a hold id', () => {
  it('refuses a close under a hold by a permit issuer without enforcement.manage', async () => {
    const permit = await mover.made('issued')
    const { holdId } = await hold.heldCase()
    const closed = await mover.move(permit, issuerWithoutEnforcement, {
      purpose: 'close',
      coreTarget: 'closed',
      holdId,
    })
    expect(errorOf(closed)).toBe('forbidden')
  })

  it('refuses a revocation under a hold by a permit issuer without enforcement.manage', async () => {
    const permit = await mover.made('issued')
    const { holdId } = await hold.heldCase()
    const revoked = await mover.move(permit, issuerWithoutEnforcement, {
      purpose: 'revoke',
      coreTarget: 'closed',
      holdId,
      closureReason: 'revoked_under_hold',
    })
    expect(errorOf(revoked)).toBe('forbidden')
  })

  it('lets an enforcement officer resume a permit the hold suspended', async () => {
    const permit = await mover.made('issued')
    const { holdId } = await hold.heldCase()
    expect((await mover.suspendUnderHold(permit, holdId, world.staff)).ok).toBe(true)
    const resumed = await mover.move(permit, enforcementOfficer, {
      purpose: 'resume',
      coreTarget: 'issued',
      holdId,
    })
    expect(resumed).toMatchObject({ ok: true, value: { state: 'issued' } })
  })
})
