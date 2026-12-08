import type { DbOrTx } from '@/db/client'
import { citationClocks, responseLength } from '@/features/citations/citationRule'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { localToUtc } from '@/features/inspections/zonedTime'
import { getLocalOptionsAt } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import type { CitationRule, LocalOptionValues } from '@/features/packs/schema'
import { townTimeZone } from '@/features/town/timeZone'
import type { CivilDate } from '@/types/civilDate'

export function citationResponseDue(
  rule: CitationRule,
  issuedOn: CivilDate,
  values: LocalOptionValues,
  ctx: { calendar: TownCalendar; packVersion: string },
): { due: SubjectDue; unit: 'days' | 'business_days' } {
  const pack = loadPack()
  const { response } = citationClocks(pack, rule)
  const length = responseLength(rule, response, values, pack.localOptions)
  return { due: computeSubjectDue({ ...response, length }, issuedOn, ctx), unit: length.unit }
}

export async function optionValuesAtIssue(
  db: DbOrTx,
  issued: { issuedOn: CivilDate; issuedAtMinute: number },
  signal: AbortSignal,
): Promise<LocalOptionValues> {
  const at = localToUtc(issued.issuedOn, issued.issuedAtMinute, await townTimeZone(db, signal))
  return (await getLocalOptionsAt(db, at, signal)).values
}
