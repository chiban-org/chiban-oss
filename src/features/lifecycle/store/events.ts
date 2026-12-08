import { and, asc, desc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseEvents } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactEvent } from '@/features/lifecycle/facts/types'
import type { CaseEventSource } from '@/features/lifecycle/runner/types'
import type { CivilDate } from '@/types/civilDate'

export interface NewCaseEvent {
  key: string
  effectiveOn: CivilDate
  source: CaseEventSource
  sourceId: string | null
  payload?: Record<string, unknown>
}

export interface CaseEventRow extends FactEvent {
  id: string
  source: CaseEventSource
  sourceId: string | null
  payload?: Record<string, unknown>
}

function instanceKeyOf(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const key = (payload as Record<string, unknown>).instance_key
  return typeof key === 'string' ? key : null
}

function toRow(row: typeof caseEvents.$inferSelect): CaseEventRow {
  return {
    id: row.id,
    key: row.eventKey,
    seq: row.seq,
    effectiveOn: row.effectiveOn as CivilDate,
    source: row.source,
    sourceId: row.sourceId,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    instanceKey: instanceKeyOf(row.payload),
  }
}

export async function appendCaseEvents(
  tx: Tx,
  ref: CaseRef,
  events: readonly NewCaseEvent[],
  recordedAt: Date,
): Promise<CaseEventRow[]> {
  const rows: CaseEventRow[] = []
  for (const event of events) {
    const [row] = await tx
      .insert(caseEvents)
      .values({
        caseKind: ref.kind,
        caseId: ref.id,
        eventKey: event.key,
        effectiveOn: event.effectiveOn,
        source: event.source,
        sourceId: event.sourceId,
        payload: event.payload ?? {},
        recordedAt,
      })
      .returning()
    if (row === undefined)
      throw new AppError(ErrorIds.DB_INVARIANT, 'case event insert returned no row')
    rows.push(toRow(row))
  }
  return rows
}

export async function caseEventsFor(db: DbOrTx, ref: CaseRef): Promise<CaseEventRow[]> {
  const rows = await db
    .select()
    .from(caseEvents)
    .where(and(eq(caseEvents.caseKind, ref.kind), eq(caseEvents.caseId, ref.id)))
    .orderBy(asc(caseEvents.seq))
  return rows.map(toRow)
}

export async function maxEventSeq(db: DbOrTx, ref: CaseRef): Promise<number> {
  const [row] = await db
    .select({ seq: caseEvents.seq })
    .from(caseEvents)
    .where(and(eq(caseEvents.caseKind, ref.kind), eq(caseEvents.caseId, ref.id)))
    .orderBy(desc(caseEvents.seq))
    .limit(1)
  return row?.seq ?? 0
}
