import { and, eq, gte, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { cureNotices, violationNotices } from '@/db/schema'
import type { CivilDate } from '@/types/civilDate'

export async function curePeriodOpen(
  tx: DbOrTx,
  input: { caseId: string; findingId: string; on: CivilDate },
): Promise<boolean> {
  const [notice] = await tx
    .select({ id: violationNotices.id })
    .from(violationNotices)
    .where(
      and(
        eq(violationNotices.caseId, input.caseId),
        sql`${violationNotices.findingIds} @> array[${input.findingId}]::uuid[]`,
        gte(violationNotices.correctBy, input.on),
      ),
    )
    .limit(1)
  if (notice !== undefined) return true
  const [cure] = await tx
    .select({ id: cureNotices.id })
    .from(cureNotices)
    .where(
      and(
        eq(cureNotices.caseId, input.caseId),
        sql`${cureNotices.findingIds} @> array[${input.findingId}]::uuid[]`,
        sql`${cureNotices.cureDue}->>'due' >= ${input.on}`,
      ),
    )
    .limit(1)
  return cure !== undefined
}
