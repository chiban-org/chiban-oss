import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inspections } from '@/db/schema'
import { inspectionLifecycleOf } from '@/features/inspections/inspectionLifecycle'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type InspectionWorld,
  insertInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { applyLifecycleTransition } from './applyLifecycleTransition'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system', job: 'lifecycles:migrate' } as const
let handle: TestDb
let w: InspectionWorld

function withSecondVersion(): { pack: Pack; v1: Lifecycle } {
  const pack = loadPack()
  const v1 = inspectionLifecycleOf(pack)
  const renamed = (key: string) => (key === 'requested' ? 'awaiting' : key)
  const v2: Lifecycle = {
    ...v1,
    version: v1.version + 1,
    initial: renamed(v1.initial),
    states: v1.states.map((s) => ({ ...s, key: renamed(s.key) })),
    transitions: v1.transitions.map((t) => ({ ...t, from: [t.from].flat().map(renamed) })),
    lifecycleTransitions: [{ fromVersion: v1.version, states: { requested: 'awaiting' } }],
  }
  return { pack: { ...pack, lifecycles: [...(pack.lifecycles ?? []), v2] }, v1 }
}

async function inspectionRow(id: string) {
  const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
  return row
}

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

describe('a lifecycle version transition on inspections', () => {
  it('moves each pinned inspection to the new version and maps its state', async () => {
    const id = await insertInspection(handle.db, w.trade.applicationId, 'rough')
    const before = await inspectionRow(id)
    const { pack, v1 } = withSecondVersion()
    const applied = await applyLifecycleTransition(
      handle.db,
      SYSTEM,
      {
        id: `${v1.key}:${v1.version}-${v1.version + 1}`,
        lifecycleKey: v1.key,
        fromVersion: v1.version,
        toVersion: v1.version + 1,
      },
      signal,
      pack,
    )
    expect(applied).toEqual({ ok: true, value: { affected: 1 } })
    expect(await inspectionRow(id)).toMatchObject({
      lifecycleVersion: v1.version + 1,
      state: 'awaiting',
      stateCategory: 'intake',
      bookingStatus: 'pending',
      rowVersion: (before?.rowVersion ?? 0) + 1,
    })
  })
})
