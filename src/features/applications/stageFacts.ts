import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { type HoldStatus, holdReadOf, holdReadsOf } from '@/features/lifecycle/holds/holdStatus'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { enteredStateIn, recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack } from '@/features/packs/loadPack'
import { entryOfState, READ_RECORDED_ENTRY, type StageColumns } from './applicationStage'

type EntryRow = StageColumns & { id: string }

export interface StageFacts {
  recordedEntry: MovePurpose | null
  suspended: boolean
  hold: HoldStatus | null
}

export type WithStageFacts<R> = R & StageFacts

function readsRecordedEntry(row: StageColumns): boolean {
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

export async function withStageFacts<R extends EntryRow>(
  db: DbOrTx,
  rows: readonly R[],
): Promise<WithStageFacts<R>[]> {
  const entries = await recordedEntries(db, rows.filter(readsRecordedEntry))
  const holds = await holdReadsOf(
    db,
    rows.map((r) => ({ kind: 'application', id: r.id })),
  )
  return rows.map((row) => {
    const held = holdReadOf(holds, { kind: 'application', id: row.id })
    return {
      ...row,
      recordedEntry: entries.get(row.id) ?? null,
      suspended: held.suspended,
      hold: held.status,
    }
  })
}

export async function withStageFact<R extends EntryRow>(
  db: DbOrTx,
  row: R,
): Promise<WithStageFacts<R>> {
  const [read] = await withStageFacts(db, [row])
  return read ?? { ...row, recordedEntry: null, suspended: false, hold: null }
}
