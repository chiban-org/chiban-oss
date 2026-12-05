import { and, asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactClock } from '@/features/lifecycle/facts/types'
import type { CivilDate } from '@/types/civilDate'


export async function clocksForCase(db: DbOrTx, ref: CaseRef): Promise<ClockRow[]> {
  return await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id)))
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
}

export function factClocksOf(rows: readonly ClockRow[]): FactClock[] {
  return rows.map((row) => ({
    ruleKey: row.ruleKey,
    status: row.status,
    currentDue: row.currentDue as CivilDate,
  }))
}
