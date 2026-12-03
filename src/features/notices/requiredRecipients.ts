import type { DeterminationFlags } from '@/features/determinations/flags'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

export function rolesMissingFromList(
  classification: ProceedingClassification,
  rules: readonly NoticeRequirementRule[],
  flags: DeterminationFlags,
  listed: readonly { roles: readonly string[] }[],
): string[] {
  const required = new Set(
    (classification.abutters?.conditionalRoles ?? [])
      .filter((c) => flags[c.when] === true)
      .map((c) => c.role),
  )
  const named = rules.flatMap((rule) =>
    rule.onlyWhen === undefined && 'roles' in rule.recipients
      ? rule.recipients.roles.filter((role) => required.has(role))
      : [],
  )
  const present = new Set(listed.flatMap((r) => r.roles))
  return [...new Set(named)].filter((role) => !present.has(role)).sort()
}
