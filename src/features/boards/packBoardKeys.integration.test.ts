import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { syncInstallToActivePack } from '@/db/migrate'
import { boardMeetings, boardMemberships, boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { createBoard } from '@/features/boards/boardAdmin'
import { boardSettingsDefault } from '@/features/boards/boardSettingsSchema'
import { loadBoardsAdminView } from '@/features/boards/boardsAdminView'
import { syncPackBoardKeys } from '@/features/boards/packBoardKeys'
import { activeBoards } from '@/features/boards/townBoards'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal
let handle: TestDb
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function boardRows() {
  return await handle.db
    .select({ id: boards.id, kind: boards.kind, fn: boards.boardFunction, name: boards.name })
    .from(boards)
    .orderBy(asc(boards.boardFunction))
}

async function syncUnder(pack: StatePack) {
  setActivePackForTest(pack)
  return await syncPackBoardKeys(handle.db, signal)
}

describe('syncing seeded boards onto the active pack board keys', () => {
  it('moves a fresh install onto the fictional keys in the post-migrate step', async () => {
    const before = await boardRows()
    setActivePackForTest(XX_PACK)
    await syncInstallToActivePack(handle.db, signal)
    const after = await boardRows()
    expect(after.map((b) => [b.fn, b.kind])).toEqual([
      ['appeals', 'review_panel'],
      ['planning', 'land_board'],
    ])
    expect(after.map((b) => b.id)).toEqual(before.map((b) => b.id))
  })

  it('keeps the meetings and members of a re-keyed board on it', async () => {
    const [planning] = (await boardRows()).filter((b) => b.fn === 'planning')
    const boardId = planning?.id ?? ''
    await handle.db.insert(boardMeetings).values({
      boardId,
      meetingDate: '2027-03-04',
      kind: 'regular',
      createdBy: admin.userId,
    })
    await handle.db.insert(boardMemberships).values({
      userId: admin.userId,
      boardId,
      title: 'chair',
      termStart: '2026-01-01',
      createdBy: admin.userId,
    })
    await syncUnder(XX_PACK)
    const [meeting] = await handle.db
      .select({ kind: boards.kind })
      .from(boardMeetings)
      .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    const [member] = await handle.db
      .select({ kind: boards.kind })
      .from(boardMemberships)
      .innerJoin(boards, eq(boards.id, boardMemberships.boardId))
    expect(meeting?.kind).toBe('land_board')
    expect(member?.kind).toBe('land_board')
  })

  it('lets Board Settings load and the advisory board be created after the sync', async () => {
    await syncUnder(XX_PACK)
    const view = await loadBoardsAdminView(handle.db, admin, signal)
    expect(view?.rows.map((r) => r.kindText)).toEqual([
      'Vellmora Land Board',
      'Vellmora Review Panel',
    ])
    expect(view?.kinds.map((k) => [k.kind, k.disabledReason === null])).toEqual([
      ['land_board', false],
      ['review_panel', false],
      ['tree_council', true],
    ])
    expect(boardSettingsDefault(await activeBoards(handle.db)).boards).toHaveLength(2)
    const council = await createBoard(
      handle.db,
      admin,
      { kind: 'tree_council', name: 'Vellmora Tree Council', shortName: 'Tree Council' },
      signal,
    )
    expect(council.ok).toBe(true)
  })

  it('refuses a second board of a unique function', async () => {
    await syncUnder(XX_PACK)
    const second = await createBoard(
      handle.db,
      admin,
      { kind: 'land_board', name: 'Second Land Board', shortName: 'Second Land Board' },
      signal,
    )
    expect(second).toEqual({ ok: false, error: 'kind_taken' })
  })

  it('refuses a board whose function is held by a row under another key', async () => {
    setActivePackForTest(XX_PACK)
    const second = await createBoard(
      handle.db,
      admin,
      { kind: 'review_panel', name: 'Second Review Panel', shortName: 'Second Review Panel' },
      signal,
    )
    expect(second).toEqual({ ok: false, error: 'kind_taken' })
  })

  it('changes nothing on a second run', async () => {
    await syncUnder(XX_PACK)
    const settled = await boardRows()
    expect(await syncUnder(XX_PACK)).toEqual([])
    expect(await boardRows()).toEqual(settled)
  })

  it('changes no rows under the New Hampshire or Maine pack', async () => {
    const before = await boardRows()
    expect(await syncUnder(NH_PACK)).toEqual([])
    expect(await syncUnder(ME_PACK)).toEqual([])
    expect(await boardRows()).toEqual(before)
  })
})
