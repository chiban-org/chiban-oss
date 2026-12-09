import { z } from 'zod'
import { type CaseKind, CaseKindSchema } from '@/features/lifecycle/caseRef'
import { type FactCondition, type OnlyWhen, OnlyWhenSchema } from './factConditions'
import { CitationSchema } from './rules'

export const DisclosureRuleSchema = z.object({
  caseKind: CaseKindSchema,
  disclosable: OnlyWhenSchema,
  citation: CitationSchema,
})

export interface DisclosureRule {
  caseKind: CaseKind
  disclosable: OnlyWhen
  citation: z.infer<typeof CitationSchema>
}

export const DisclosureManifestFields = {
  disclosure: z.array(DisclosureRuleSchema).optional(),
}

export interface DisclosureManifest {
  disclosure?: DisclosureRule[]
}

function eventDateInLinked(cond: OnlyWhen | undefined, insideLinked: boolean): boolean {
  if (cond === undefined) return false
  const list: FactCondition[] = Array.isArray(cond) ? cond : [cond]
  return list.some((c) => {
    if (c.fact === 'eventDate') return insideLinked
    if (c.fact === 'atLeast') return eventDateInLinked(c.of, insideLinked)
    if (c.fact === 'linked') return eventDateInLinked(c.match.qualifies, true)
    return false
  })
}

export function disclosureIssues(m: {
  disclosure?: readonly { caseKind: CaseKind; disclosable: OnlyWhen }[]
}): string[] {
  const rules = m.disclosure ?? []
  const kinds = rules.map((d) => d.caseKind)
  const twice = [...new Set(kinds.filter((kind, i) => kinds.indexOf(kind) !== i))].map(
    (kind) => `disclosure: ${kind} has two rules`,
  )
  const linkedAges = rules
    .filter((d) => eventDateInLinked(d.disclosable, false))
    .map(
      (d) =>
        `disclosure ${d.caseKind} condition reads eventDate inside linked.qualifies, which the daily disclosure refresh cannot follow`,
    )
  return [...twice, ...linkedAges]
}
