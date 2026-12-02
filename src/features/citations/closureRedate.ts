import { asc, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { citations } from '@/db/schema'
import { citationRuleAt, packCitationRule } from '@/features/citations/citationRule'
import { citationResponseDue, optionValuesAtIssue } from '@/features/citations/responseDue'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { CivilDate } from '@/types/civilDate'

export interface RedatedResponse {
  id: string
  before: SubjectDue
  after: SubjectDue
}

export async function redateOpenCitationResponses(
  tx: Tx,
  calendar: TownCalendar,
  signal: AbortSignal,
): Promise<RedatedResponse[]> {
  signal.throwIfAborted()
  if (packCitationRule() === null) return []
  const open = await tx
    .select()
    .from(citations)
    .where(eq(citations.status, 'issued'))
    .orderBy(asc(citations.id))
    .for('update')
  const moved: RedatedResponse[] = []
  for (const row of open) {
    const values = await optionValuesAtIssue(
      tx,
      { issuedOn: row.issuedOn as CivilDate, issuedAtMinute: row.issuedAtMinute },
      signal,
    )
    const after = citationResponseDue(
      citationRuleAt(row.ruleKey, row.ruleVersion),
      row.issuedOn as CivilDate,
      values,
      { calendar, packVersion: row.responseDue.packVersion },
    )
    if (after.due <= row.responseDue.due) continue
    await tx.update(citations).set({ responseDue: after }).where(eq(citations.id, row.id))
    moved.push({ id: row.id, before: row.responseDue, after })
  }
  return moved
}
