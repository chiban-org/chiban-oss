import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { enteredStateIn, recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack } from '@/features/packs/loadPack'
import { entryOfState, READ_RECORDED_ENTRY, type StageRow } from './applicationStage'

type EntryRow = StageRow & { id: string }
type Read<R> = R & { recordedEntry?: MovePurpose | null }

function readsRecordedEntry(row: StageRow): boolean {
  if (row.state === PRE_FILING_STATE || row.lifecycleKey === null) return false
  const lifecycle = loadPack().lifecycles?.find(
    (l) => l.key === row.lifecycleKey && l.version === row.lifecycleVersion,
  )
  return lifecycle !== undefined && entryOfState(lifecycle, row.state) === READ_RECORDED_ENTRY
}

async function recordedEntries(
  db: DbOrTx,
  rows: readonly EntryRow[],
): Promise<Map<string, MovePurpose | null>> {
  const found = new Map<string, MovePurpose | null>()
  if (rows.length === 0) return found
  const moves = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, 'application'),
        inArray(
          caseTransitions.caseId,
          rows.map((r) => r.id),
        ),
        isNull(caseTransitions.supersededBy),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
  const pack = loadPack()
  for (const row of rows) {
    const entered = moves.find(
      (m) =>
        m.caseId === row.id && enteredStateIn(pack, m, row.lifecycleVersion ?? 0) === row.state,
    )
    found.set(
      row.id,
      entered === undefined ? null : (recordedTransition(pack, entered)?.purpose ?? null),
    )
  }
  return found
}

export async function withRecordedEntries<R extends EntryRow>(
  db: DbOrTx,
  rows: readonly R[],
): Promise<Read<R>[]> {
  const reading = rows.filter(readsRecordedEntry)
  if (reading.length === 0) return [...rows]
  const entries = await recordedEntries(db, reading)
  return rows.map((row) =>
    entries.has(row.id) ? { ...row, recordedEntry: entries.get(row.id) ?? null } : row,
  )
}

export async function withRecordedEntry<R extends EntryRow>(db: DbOrTx, row: R): Promise<Read<R>> {
  const [read] = await withRecordedEntries(db, [row])
  return read ?? row
}
