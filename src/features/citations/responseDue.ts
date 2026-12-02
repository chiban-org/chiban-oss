import { citationClocks, responseLength } from '@/features/citations/citationRule'
import { computeSubjectDue, type SubjectDue } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { CitationRule, LocalOptionValues } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export function citationResponseDue(
  rule: CitationRule,
  issuedOn: CivilDate,
  values: LocalOptionValues,
  ctx: { calendar: TownCalendar; packVersion: string },
): SubjectDue {
  const pack = loadPack()
  const { response } = citationClocks(pack, rule)
  const length = responseLength(rule, response, values, pack.localOptions)
  return computeSubjectDue({ ...response, length }, issuedOn, ctx)
}
