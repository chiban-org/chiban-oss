import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseEvents, caseTransitions } from '@/db/schema'
import type { VestingRecordRow } from './active'

export async function vestedUnitsOf(
  db: DbOrTx,
  record: VestingRecordRow,
  quantityField: string,
): Promise<number> {
  if (record.fixedByEventId === null) return 0
  const [row] = await db
    .select({ payload: caseTransitions.payload })
    .from(caseEvents)
    .innerJoin(caseTransitions, eq(caseTransitions.id, caseEvents.sourceId))
    .where(eq(caseEvents.id, record.fixedByEventId))
  const payload = new Map(Object.entries((row?.payload ?? {}) as Record<string, unknown>))
  const units = payload.get(quantityField)
  return typeof units === 'number' && Number.isFinite(units) ? units : 0
}
