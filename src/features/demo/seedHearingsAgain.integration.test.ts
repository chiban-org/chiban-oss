import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  boardMeetings,
  boardMemberships,
  boardPacketMembers,
  boardPackets,
  users,
} from '@/db/schema'
import { loadActor } from '@/features/auth/actor'
import { packetItemRows } from '@/features/boards/packetContents'
import { trackPacket } from '@/features/boards/packetTrack'
import { DEMO_DOMAIN } from '@/features/demo/domain'
import { seedDemo } from '@/features/demo/seedDemo'
import { actorFor } from '@/features/demo/seedPermitSupport'
import { boardIdOf } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { demoSeedDeps, useDemoStoryClock } from '@/test/demoSeedDeps'

const signal = new AbortController().signal
let handle: TestDb

beforeAll(async () => {
  useDemoStoryClock()
  handle = await makeTestDb()
  await seedDemo(handle.db, signal, { ...(await demoSeedDeps()), screenStates: true })
})
afterAll(async () => {
  vi.useRealTimers()
  await handle.drop()
})

async function member(local: string) {
  const [row] = await handle.db
    .select()
    .from(users)
    .where(eq(users.email, `${local}@${DEMO_DOMAIN}`))
  const actor = await loadActor(handle.db, row?.id ?? '', signal)
  if (actor === null) throw new Error(`no ${local}`)
  return actor
}

async function packetFor(meetingId: string) {
  const [row] = await handle.db
    .select()
    .from(boardPackets)
    .where(eq(boardPackets.meetingId, meetingId))
  return row
}

async function meetingOn(board: 'planning_board' | 'zba', date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, board)
  const [row] = await handle.db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(and(eq(boardMeetings.boardId, boardId), eq(boardMeetings.meetingDate, date)))
  return row?.id ?? ''
}

describe('seeding the demo again', () => {
  const reseed = async () =>
    await seedDemo(handle.db, signal, { ...(await demoSeedDeps()), screenStates: true })
  let sentPacketId = ''
  let changedPacketId = ''
  let readsBefore: Awaited<ReturnType<typeof trackPacket>> = []
  let itemCountBefore = 0
  let memberCountBefore = 0
  let readsAfterFirst: Awaited<ReturnType<typeof trackPacket>> = []
  let itemCountAfterFirst = 0
  let memberCountAfterSecond = 0
  let stalePacketId = ''

  beforeAll(async () => {
    sentPacketId = (await packetFor(await meetingOn('planning_board', '2026-12-09')))?.id ?? ''
    changedPacketId = (await packetFor(await meetingOn('zba', '2026-12-15')))?.id ?? ''
    readsBefore = await trackPacket(handle.db, sentPacketId)
    itemCountBefore = (await packetItemRows(handle.db, changedPacketId)).length
    const members = eq(boardPacketMembers.packetId, sentPacketId)
    memberCountBefore = (await handle.db.select().from(boardPacketMembers).where(members)).length
    await reseed()
    readsAfterFirst = await trackPacket(handle.db, sentPacketId)
    itemCountAfterFirst = (await packetItemRows(handle.db, changedPacketId)).length
    await handle.db.delete(boardPacketMembers).where(members)
    const staff = await actorFor(handle.db, 'staff', signal)
    const [stale] = await handle.db
      .insert(boardPackets)
      .values({
        title: 'Planning Board agenda',
        boardId: await boardIdOf(handle.db, 'planning_board'),
        meetingDate: '2026-07-14',
        createdBy: staff.userId,
      })
      .returning({ id: boardPackets.id })
    stalePacketId = stale?.id ?? ''
    await reseed()
    memberCountAfterSecond = (await handle.db.select().from(boardPacketMembers).where(members))
      .length
  }, 240_000)

  it('seats the staff board member Bea Board on the ZBA once', async () => {
    const bea = await member('board')
    expect(bea.kind).toBe('staff')
    const seats = await handle.db
      .select({ boardId: boardMemberships.boardId })
      .from(boardMemberships)
      .where(eq(boardMemberships.userId, bea.userId))
    expect(seats).toEqual([{ boardId: await boardIdOf(handle.db, 'zba') }])
  })

  it('adds nothing to the sent packet or the packet with a change not sent', () => {
    expect(itemCountAfterFirst).toBe(itemCountBefore)
    expect(readsAfterFirst).toEqual(readsBefore)
  })

  it('sends a packet that the migration marked sent but no member received', () => {
    expect(memberCountBefore).toBeGreaterThan(0)
    expect(memberCountAfterSecond).toBe(memberCountBefore)
  })

  it('removes the old demo packet that names no meeting', async () => {
    const left = await handle.db
      .select()
      .from(boardPackets)
      .where(eq(boardPackets.id, stalePacketId))
    expect(left).toEqual([])
    expect((await handle.db.select().from(boardPackets)).every((p) => p.meetingId !== null)).toBe(
      true,
    )
  })
})
