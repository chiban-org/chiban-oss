import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, lifecycleTransitionsApplied } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VERSIONED_KEY } from '@/test/packs/xx/versionedLifecycle'
import { XX_VERSION_CHAIN } from '@/test/versionChainPack'
import type { LifecycleVersionTransition } from './applyLifecycleTransition'
import { runLifecycleMigrate } from './lifecycleMigrateCli'

const signal = new AbortController().signal
const step = (fromVersion: number, toVersion: number): LifecycleVersionTransition => ({
  id: `${XX_VERSIONED_KEY}:${fromVersion}-${toVersion}`,
  lifecycleKey: XX_VERSIONED_KEY,
  fromVersion,
  toVersion,
})

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pinnedCase(state: string, stateCategory: StateCategory): Promise<string> {
  setActivePackForTest(null)
  const id = (await makeApplication(handle.db, world)).applicationId
  setActivePackForTest(XX_VERSION_CHAIN)
  await handle.db
    .update(applications)
    .set({ lifecycleKey: XX_VERSIONED_KEY, lifecycleVersion: 1, state, stateCategory })
    .where(eq(applications.id, id))
  return id
}

async function pinOf(id: string) {
  const [row] = await handle.db
    .select({ version: applications.lifecycleVersion, state: applications.state })
    .from(applications)
    .where(eq(applications.id, id))
  return row
}

async function claimed(): Promise<string[]> {
  const rows = await handle.db
    .select({ id: lifecycleTransitionsApplied.id })
    .from(lifecycleTransitionsApplied)
  return rows.map((r) => r.id).sort()
}

describe('the lifecycle migration command', () => {
  it('runs an earlier mapping first whatever order the pack lists them in', async () => {
    const id = await pinnedCase('review', 'open')
    const lines: string[] = []
    expect(
      await runLifecycleMigrate(handle.db, [step(2, 3), step(1, 2)], (l) => lines.push(l), signal),
    ).toBe(0)
    expect(await pinOf(id)).toEqual({ version: 3, state: 'desk_review' })
  })

  it('leaves a dependent mapping unclaimed after a refusal so a rerun can finish the chain', async () => {
    const dropped = await pinnedCase('dropped_state', 'open')
    const id = await pinnedCase('review', 'open')
    const lines: string[] = []
    expect(
      await runLifecycleMigrate(handle.db, [step(1, 2), step(2, 3)], (l) => lines.push(l), signal),
    ).toBe(1)
    expect(await claimed()).toEqual([])
    expect(lines.some((l) => l.startsWith(`${step(2, 3).id}: skipped`))).toBe(true)
    await handle.db.delete(applications).where(eq(applications.id, dropped))
    expect(
      await runLifecycleMigrate(handle.db, [step(1, 2), step(2, 3)], (l) => lines.push(l), signal),
    ).toBe(0)
    expect(await pinOf(id)).toEqual({ version: 3, state: 'desk_review' })
  })
})
