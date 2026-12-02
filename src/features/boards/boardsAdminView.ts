import { and, eq, gte, isNull, or, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { boardMeetings, boardMemberships } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import {
  boardBehaviour,
  boardType,
  functionOfBoard,
  packBoardTypes,
} from '@/features/boards/boardFunctions'
import { type BoardRow, boardRowsOfAnyKind } from '@/features/boards/townBoards'
import { activePack } from '@/features/packs/registry'
import type { BoardKind } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'

export interface BoardAdminRow {
  id: string
  name: string
  shortName: string
  kindText: string
  seated: number
  nextMeetingText: string | null
  active: boolean
  readOnlyNote: string | null
}

export interface BoardKindOption {
  kind: BoardKind
  label: string
  description: string
  defaultShortName: string
  disabledReason: string | null
}

export interface BoardsAdminView {
  rows: BoardAdminRow[]
  kinds: BoardKindOption[]
}

const UNDECLARED_KIND_TEXT = 'Not a board type of this state'
const UNDECLARED_KEPT_NOTE =
  "This state's pack has no board of this kind. The board is kept because it has meetings, packets, board reviews or members, and cannot be changed here."

function disabledReason(kind: BoardKind, boards: readonly BoardRow[]): string | null {
  const fn = functionOfBoard(kind)
  const held = boards.some((b) => b.boardFunction === fn && b.archivedAt === null)
  return boardBehaviour(kind).uniquePerTown && held
    ? `The town already has an active ${boardType(kind).label}. Archive it first to add another.`
    : null
}

async function seatedCounts(db: Db, today: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ boardId: boardMemberships.boardId, n: sql<number>`count(*)::int` })
    .from(boardMemberships)
    .where(
      and(
        sql`${boardMemberships.termStart} <= ${today}`,
        or(isNull(boardMemberships.termEnd), gte(boardMemberships.termEnd, today)),
      ),
    )
    .groupBy(boardMemberships.boardId)
  return new Map(rows.map((r) => [r.boardId, r.n]))
}

async function nextMeetings(db: Db, today: string): Promise<Map<string, string>> {
  const rows = await db
    .select({
      boardId: boardMeetings.boardId,
      next: sql<string>`min(${boardMeetings.meetingDate})`,
    })
    .from(boardMeetings)
    .where(and(eq(boardMeetings.status, 'scheduled'), gte(boardMeetings.meetingDate, today)))
    .groupBy(boardMeetings.boardId)
  return new Map(rows.map((r) => [r.boardId, r.next]))
}

export async function loadBoardsAdminView(
  db: Db,
  actor: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<BoardsAdminView | null> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'config.edit', signal))) return null
  const today = await townToday(db, now, signal)
  const boards = await boardRowsOfAnyKind(db)
  const [seated, next] = await Promise.all([seatedCounts(db, today), nextMeetings(db, today)])
  const declared = packBoardTypes()
  const rows = boards.map((b) => {
    const nextOn = next.get(b.id)
    const type = declared.find((t) => t.key === b.kind)
    const active = b.archivedAt === null
    return {
      id: b.id,
      name: b.name,
      shortName: b.shortName,
      kindText: type?.label ?? UNDECLARED_KIND_TEXT,
      seated: seated.get(b.id) ?? 0,
      nextMeetingText: nextOn === undefined ? null : formatCivilDate(nextOn),
      active,
      readOnlyNote: type === undefined && active ? UNDECLARED_KEPT_NOTE : null,
    }
  })
  return {
    rows: [...rows.filter((r) => r.active), ...rows.filter((r) => !r.active)],
    kinds: packBoardTypes().map((type) => ({
      kind: type.key,
      label: type.label,
      description: type.description,
      defaultShortName: type.defaultShortName,
      disabledReason: disabledReason(type.key, boards),
    })),
  }
}
