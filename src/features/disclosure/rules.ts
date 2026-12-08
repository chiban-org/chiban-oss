import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import type { Pack } from '@/features/packs/loadPack'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'

export function disclosureRuleOf(
  pack: Pick<Pack, 'disclosure'>,
  kind: CaseKind,
): DisclosureRule | null {
  return (pack.disclosure ?? []).find((rule) => rule.caseKind === kind) ?? null
}

export function disclosureHolds(rule: DisclosureRule, ctx: CaseFactContext): boolean {
  return evaluateCondition(ctx, rule.disclosable)
}

export function noonOf(day: string): Date {
  return new Date(`${day}T12:00:00Z`)
}

export function dependsOnDeadline(rule: DisclosureRule): boolean {
  return JSON.stringify(rule.disclosable).includes('"fact":"clockDeadline"')
}
