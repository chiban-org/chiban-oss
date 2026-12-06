import { and, eq, inArray, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseEvents, clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'

export async function supersedeMoveClocks(tx: Tx, ref: CaseRef, moveId: string): Promise<void> {
  const events = await tx
    .select({ seq: caseEvents.seq })
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
        eq(caseEvents.sourceId, moveId),
      ),
    )
  if (events.length === 0) return
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededReason: 'outcome_superseded' })
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        inArray(
          clocks.startedByEventSeq,
          events.map((e) => e.seq),
        ),
        ne(clocks.status, 'superseded'),
      ),
    )
}

export async function metLapsedClock(
  tx: Tx,
  ref: CaseRef,
  ruleKey: string,
  metOn: CivilDate,
): Promise<void> {
  await tx
    .update(clocks)
    .set({ status: 'met', metOn })
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, ruleKey),
        eq(clocks.status, 'lapsed'),
      ),
    )
}
