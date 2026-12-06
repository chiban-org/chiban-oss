import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, auditLog } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_VERSIONED, XX_VERSIONED_KEY } from '@/test/packs/xx/versionedLifecycle'
import { staffActor } from '@/test/parcels'
import { err } from '@/types/result'
import {
  applyLifecycleTransition,
  type LifecycleVersionTransition,
} from './applyLifecycleTransition'

const signal = new AbortController().signal
const T1: LifecycleVersionTransition = {
  id: 'xx.versioned:1-2',
  lifecycleKey: XX_VERSIONED_KEY,
  fromVersion: 1,
  toVersion: 2,
}
let handle: TestDb
let world: PermitWorld
let admin: Actor
let clerk: Actor
let inReview: string
let decided: string
let spare: string

async function pinCase(
  applicationId: string,
  state: string,
  stateCategory: StateCategory,
): Promise<string> {
  await handle.db
    .update(applications)
    .set({ lifecycleKey: XX_VERSIONED_KEY, lifecycleVersion: 1, state, stateCategory })
    .where(eq(applications.id, applicationId))
  return applicationId
}

async function pinAndState(id: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'application missing')
  return {
    lifecycleVersion: row.lifecycleVersion,
    state: row.state,
    stateCategory: row.stateCategory,
  }
}

async function caseRowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  admin = world.admin
  clerk = await staffActor(handle.db, 'inspector')
  inReview = await pinCase(
    (await makeApplication(handle.db, world)).applicationId,
    'review',
    'open',
  )
  decided = await pinCase(
    (await makeApplication(handle.db, world)).applicationId,
    'decided',
    'closed_approved',
  )
  spare = (await makeApplication(handle.db, world)).applicationId
  setActivePackForTest(XX_VERSIONED)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(result.error))
  return result.value
}

describe('applying a lifecycle version mapping', () => {
  it('moves pinned cases to the new version and maps their state', async () => {
    expect(unwrap(await applyLifecycleTransition(handle.db, admin, T1, signal))).toEqual({
      affected: 2,
    })
    expect(await pinAndState(inReview)).toEqual({
      lifecycleVersion: 2,
      state: 'staff_review',
      stateCategory: 'open',
    })
    expect(await pinAndState(decided)).toEqual({
      lifecycleVersion: 2,
      state: 'decided',
      stateCategory: 'decided',
    })
  })

  it('keeps an unfiled draft in its draft state and moves its pin', async () => {
    await pinCase(spare, 'draft', 'intake')
    expect(unwrap(await applyLifecycleTransition(handle.db, admin, T1, signal))).toEqual({
      affected: 3,
    })
    expect(await pinAndState(spare)).toEqual({
      lifecycleVersion: 2,
      state: 'draft',
      stateCategory: 'intake',
    })
    expect(await pinAndState(inReview)).toMatchObject({
      lifecycleVersion: 2,
      state: 'staff_review',
    })
  })

  it('writes an audit row per case', async () => {
    await applyLifecycleTransition(handle.db, admin, T1, signal)
    const rows = await handle.db
      .select({ entityId: auditLog.entityId })
      .from(auditLog)
      .where(eq(auditLog.action, 'lifecycle.version_applied'))
    expect(rows.map((r) => r.entityId).sort()).toEqual([inReview, decided].sort())
  })

  it('refuses the whole apply when a state is unmapped and missing from the new version', async () => {
    await pinCase(spare, 'dropped_state', 'open')
    expect(await applyLifecycleTransition(handle.db, admin, T1, signal)).toEqual(
      err({ unmappedStates: ['dropped_state'] }),
    )
    expect(await pinAndState(inReview)).toMatchObject({ lifecycleVersion: 1, state: 'review' })
  })

  it('applies once', async () => {
    await applyLifecycleTransition(handle.db, admin, T1, signal)
    expect(await applyLifecycleTransition(handle.db, admin, T1, signal)).toEqual(
      err('already_applied'),
    )
  })

  it('refuses a user without config.edit', async () =>
    expect(await applyLifecycleTransition(handle.db, clerk, T1, signal)).toEqual(err('forbidden')))

  it('waits for an office closure edit before it locks the cases', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = applyLifecycleTransition(handle.db, admin, T1, signal)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(inReview)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
