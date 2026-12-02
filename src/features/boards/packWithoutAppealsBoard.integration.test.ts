import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { syncInstallToActivePack } from '@/db/migrate'
import { auditLog, boardMeetings, boardMemberships, boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { loadBoardsAdminView } from '@/features/boards/boardsAdminView'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal

function xxWithoutAppealsBoard(): StatePack {
  const base = XX_PACK.manifest
  const manifest = PackManifestSchema.parse({
    ...base,
    boardTypes: base.boardTypes.filter((t) => t.function !== 'appeals'),
    classifications: base.classifications.map((c) =>
      c.boardKind === 'review_panel' ? { ...c, boardKind: 'land_board' } : c,
    ),
  })
  return { ...XX_PACK, manifest }
}

let handle: TestDb
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  setActivePackForTest(xxWithoutAppealsBoard())
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function boardRows() {
  const rows = await handle.db.select().from(boards).orderBy(asc(boards.boardFunction))
  return rows.map((b) => ({ fn: b.boardFunction, kind: b.kind, archived: b.archivedAt !== null }))
}

async function seededAppealsBoardId() {
  const rows = await handle.db.select().from(boards)
  return rows.find((b) => b.boardFunction === 'appeals')?.id ?? ''
}

describe('a pack that declares no appeals board', () => {
  it('archives the unused seeded appeals board and loads Board Settings', async () => {
    await syncInstallToActivePack(handle.db, signal)
    expect(await boardRows()).toEqual([
      { fn: 'appeals', kind: 'zba', archived: true },
      { fn: 'planning', kind: 'land_board', archived: false },
    ])
    const view = await loadBoardsAdminView(handle.db, admin, signal)
    expect(view?.rows.map((r) => [r.kindText, r.active, r.readOnlyNote])).toEqual([
      ['Vellmora Land Board', true, null],
      ['Not a board type of this state', false, null],
    ])
  })

  it('keeps a seeded appeals board with meetings, read-only with a note', async () => {
    await handle.db.insert(boardMeetings).values({
      boardId: await seededAppealsBoardId(),
      meetingDate: '2027-03-04',
      kind: 'regular',
      createdBy: admin.userId,
    })
    await syncInstallToActivePack(handle.db, signal)
    expect(await boardRows()).toEqual([
      { fn: 'appeals', kind: 'zba', archived: false },
      { fn: 'planning', kind: 'land_board', archived: false },
    ])
    const view = await loadBoardsAdminView(handle.db, admin, signal)
    const kept = view?.rows.find((r) => r.kindText === 'Not a board type of this state')
    expect(kept).toMatchObject({ active: true })
    expect(kept?.readOnlyNote).toBe(
      "This state's pack has no board of this kind. The board is kept because it has meetings, packets, board reviews or members, and cannot be changed here.",
    )
  })

  it('keeps a seeded appeals board whose only link is a seated member', async () => {
    await handle.db.insert(boardMemberships).values({
      userId: admin.userId,
      boardId: await seededAppealsBoardId(),
      title: 'chair',
      termStart: '2026-01-01',
      createdBy: admin.userId,
    })
    await syncInstallToActivePack(handle.db, signal)
    expect(await boardRows()).toEqual([
      { fn: 'appeals', kind: 'zba', archived: false },
      { fn: 'planning', kind: 'land_board', archived: false },
    ])
  })

  it('records an automatic archive in the audit log like a manual one, by a system job', async () => {
    const boardId = await seededAppealsBoardId()
    await syncInstallToActivePack(handle.db, signal)
    const rows = await handle.db.select().from(auditLog).where(eq(auditLog.entityId, boardId))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      actorKind: 'system',
      actorUserId: null,
      actorJob: 'migrate.sync_pack_boards',
      action: 'board.archive',
      entityType: 'board',
      before: { archivedAt: null },
    })
    expect(typeof (rows[0]?.after as { archivedAt?: unknown }).archivedAt).toBe('string')
    await syncInstallToActivePack(handle.db, signal)
    expect(
      await handle.db.select().from(auditLog).where(eq(auditLog.entityId, boardId)),
    ).toHaveLength(1)
  })

  it('changes nothing on a second run', async () => {
    await syncInstallToActivePack(handle.db, signal)
    const settled = await boardRows()
    await syncInstallToActivePack(handle.db, signal)
    expect(await boardRows()).toEqual(settled)
  })
})
