import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardMeetings, boardPacketItems, boardPackets } from '@/db/schema'
import { gatherPacket } from '@/features/boards/packetGather'
import { savePacket } from '@/features/boards/packetSave'
import { boardIdOf } from '@/features/boards/townBoards'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { applicationDocument, type PacketFlow, packetFlow } from '@/test/packetFlowFixtures'

const signal = new AbortController().signal
let handle: TestDb
let store: ObjectStore
let flow: PacketFlow

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  flow = await packetFlow(handle.db, store)
})
afterEach(async () => {
  await handle.drop()
})

describe('packet board check', () => {
  it('a zoning board document cannot go into a planning board packet', async () => {
    const documentId = await applicationDocument(handle.db, store, flow, {
      title: 'Site plan',
      audiences: ['board'],
    })
    await handle.db
      .update(boardMeetings)
      .set({ boardId: await boardIdOf(handle.db, 'planning_board') })
      .where(eq(boardMeetings.id, flow.meetingId))
    const view = await gatherPacket(handle.db, flow.world.staff, flow.meetingId, signal)
    if (!view.ok) throw new Error(view.error)
    const candidate = view.value.groups
      .flatMap((g) => g.candidates)
      .find((c) => c.documentId === documentId)
    expect(candidate?.exclusion).toEqual({
      kind: 'other_board',
      boardShortName: 'Zoning Board of Adjustment',
    })
    expect(
      await savePacket(
        handle.db,
        store,
        flow.world.staff,
        { meetingId: flow.meetingId, documentIds: [documentId], trcApplicationIds: [] },
        signal,
      ),
    ).toEqual({ ok: false, error: { notForBoard: [documentId] } })
    expect(await handle.db.select().from(boardPackets)).toEqual([])
    expect(await handle.db.select().from(boardPacketItems)).toEqual([])
  })
})
