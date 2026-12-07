import { z } from 'zod'
import { type CaseKind, CaseKindSchema } from '@/features/lifecycle/caseRef'
import { type OnlyWhen, OnlyWhenSchema } from './factConditions'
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

export function disclosureIssues(m: { disclosure?: readonly { caseKind: CaseKind }[] }): string[] {
  const kinds = (m.disclosure ?? []).map((d) => d.caseKind)
  return [...new Set(kinds.filter((kind, i) => kinds.indexOf(kind) !== i))].map(
    (kind) => `disclosure: ${kind} has two rules`,
  )
}
