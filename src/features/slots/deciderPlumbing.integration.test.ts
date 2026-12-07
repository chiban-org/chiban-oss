import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { slotBindings } from '@/db/schema'
import { decidingBoardId } from '@/features/lifecycle/disqualifications/seatedCount'
import { deciderFor } from '@/features/lifecycle/panel/moveDecider'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ISSUING_SLOT, XX_SLOT_DECIDER } from '@/test/packs/xx/slotDecider'

const signal = new AbortController().signal

const BY_SLOT_ONLY: LifecycleTransition = {
  key: 'decide',
  label: 'Decide',
  from: 'under_review',
  to: 'decided',
  action: { type: 'body_vote' },
  actors: [XX_ISSUING_SLOT],
}

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SLOT_DECIDER)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a slot among the actors of a move', () => {
  it('is not taken for a board kind when nobody is chosen to decide', async () =>
    expect(await deciderFor(handle.db, world.staff, BY_SLOT_ONLY)).toEqual({
      kind: 'person',
      userId: world.staff.userId,
    }))

  it("counts the bound board's members for a vote by the slot", async () => {
    const [binding] = await handle.db
      .insert(slotBindings)
      .values({
        slotKey: XX_ISSUING_SLOT,
        source: 'town',
        boardId: world.reviewPanelId,
        boundOn: '2027-01-01',
      })
      .returning()
    const decider = { kind: 'slot', slot: XX_ISSUING_SLOT, bindingId: binding?.id ?? '' } as const
    expect(await decidingBoardId(handle.db, BY_SLOT_ONLY, signal, decider)).toBe(
      world.reviewPanelId,
    )
  })
})
