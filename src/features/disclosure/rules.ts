import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { Pack } from '@/features/packs/loadPack'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'

export function disclosureRuleOf(pack: Pack, kind: CaseKind): DisclosureRule | null {
  return (pack.disclosure ?? []).find((rule) => rule.caseKind === kind) ?? null
}
