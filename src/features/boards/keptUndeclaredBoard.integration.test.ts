import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { syncInstallToActivePack } from '@/db/migrate'
import { boardMeetings, boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import {
  archiveBlockers,
  archiveBoard,
  createBoard,
  renameBoard,
} from '@/features/boards/boardAdmin'
import { checkBoardSettings } from '@/features/boards/boardSettingsChecks'
import { boardSettingsDefault } from '@/features/boards/boardSettingsSchema'
import { loadBoardsAdminView } from '@/features/boards/boardsAdminView'
import { meetingFilterBoards } from '@/features/boards/meetingList'
import { activeBoards, allBoards, type BoardRow } from '@/features/boards/townBoards'
import { editorBoards } from '@/features/config/editorContext'
import { loadUpcomingMeetings } from '@/features/hearings/publicMeetings'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-01T15:00:00Z')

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
let kept: BoardRow

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  setActivePackForTest(xxWithoutAppealsBoard())
  const rows = await handle.db.select().from(boards)
  const appeals = rows.find((b) => b.boardFunction === 'appeals')
  if (appeals === undefined) throw new Error('no seeded appeals board')
  kept = appeals
  await handle.db.insert(boardMeetings).values({
    boardId: kept.id,
    meetingDate: '2027-03-04',
    kind: 'regular',
    createdBy: admin.userId,
  })
  await syncInstallToActivePack(handle.db, signal)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const kinds = (rows: readonly { kind: string }[]) => rows.map((r) => r.kind)

describe('a kept board whose kind the active pack does not declare', () => {
  it('is left out of the board lists the engine works from', async () => {
    expect(kinds(await activeBoards(handle.db))).toEqual(['land_board'])
    expect(kinds(await allBoards(handle.db))).toEqual(['land_board'])
    expect(kinds(await meetingFilterBoards(handle.db, 'upcoming', '2027-03-01', 0))).toEqual([
      'land_board',
    ])
    const upcoming = await loadUpcomingMeetings(handle.db, '2027-03-01' as CivilDate, signal)
    expect(upcoming.map((m) => m.boardShortName)).not.toContain(kept.shortName)
  })

  it('builds, edits and checks board settings without it', async () => {
    const active = await activeBoards(handle.db)
    const defaults = boardSettingsDefault(active)
    expect(defaults.boards.map((b) => b.boardId)).not.toContain(kept.id)
    expect(editorBoards(active).map((b) => b.kind)).toEqual(['land_board'])
    expect(checkBoardSettings(defaults, active)).toBeNull()
  })

  it('is listed on Board Settings only, read-only, and refuses rename and archive', async () => {
    const view = await loadBoardsAdminView(handle.db, admin, signal, NOW)
    expect(view?.rows.find((r) => r.id === kept.id)?.readOnlyNote).not.toBeNull()
    expect(await archiveBlockers(handle.db, kept, signal, NOW)).toEqual([
      'It has 1 scheduled meeting ahead. Cancel it first.',
    ])
    expect(
      await renameBoard(
        handle.db,
        admin,
        { boardId: kept.id, name: 'Renamed', shortName: 'Renamed' },
        signal,
      ),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(await archiveBoard(handle.db, admin, { boardId: kept.id }, signal, NOW)).toEqual({
      ok: false,
      error: 'not_found',
    })
  })

  it('still holds its name against a new board', async () => {
    expect(
      await createBoard(
        handle.db,
        admin,
        { kind: 'tree_council', name: kept.name, shortName: 'Council' },
        signal,
      ),
    ).toEqual({ ok: false, error: 'name_taken' })
  })
})
