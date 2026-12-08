import type { PackRule } from './manifest'
import type { NoticeRequirementRule } from './rules'

function continuousIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.continuous !== true) return []
    const countsInDays = r.length.unit === 'days' && !('earlierOfNextRegularMeeting' in r.length)
    return countsInDays ? [] : [`clock ${r.key} is continuous and must count in days`]
  })
}

function allowedAdjustmentIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.allowedAdjustments === undefined) return []
    const issues: string[] = []
    if (r.extension.allowed && !r.allowedAdjustments.includes('extension')) {
      issues.push(`clock ${r.key} allows extension but allowedAdjustments omits it`)
    }
    if (r.waivable && !r.allowedAdjustments.includes('waiver')) {
      issues.push(`clock ${r.key} is waivable but allowedAdjustments omits waiver`)
    }
    return issues
  })
}

function fixedLeadDays(rules: PackRule[], rule: NoticeRequirementRule): number | null {
  const lead = rules.find((r) => r.key === rule.leadRuleKey)
  if (lead?.kind !== 'clock') return null
  if (lead.length.unit !== 'days' || !('value' in lead.length)) return null
  return lead.length.value
}

function earliestBeforeIssues(rules: PackRule[], rule: NoticeRequirementRule): string[] {
  if (rule.earliestBefore === undefined) return []
  const issues: string[] = []
  if (rule.stage !== 'before_hearing') {
    issues.push(`notice_requirement ${rule.key} earliestBefore needs a before_hearing stage`)
  }
  const lead = fixedLeadDays(rules, rule)
  if (lead !== null && rule.earliestBefore.value <= lead) {
    issues.push(`notice_requirement ${rule.key} earliestBefore must be longer than its lead`)
  }
  return issues
}

const PLANNED_FACTS: readonly string[] = ['determination', 'localOption', 'atLeast']

function factsNamed(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(factsNamed)
  if (value === null || typeof value !== 'object') return []
  const own = 'fact' in value && typeof value.fact === 'string' ? [value.fact] : []
  return [...own, ...Object.values(value).flatMap(factsNamed)]
}

function leadLengthIssues(rules: PackRule[], rule: NoticeRequirementRule): string[] {
  const lead = rules.find((r) => r.key === rule.leadRuleKey)
  if (lead?.kind !== 'clock' || !('cases' in lead.length)) return []
  const unread = new Set(
    lead.length.cases.flatMap((c) => factsNamed(c.when)).filter((f) => !PLANNED_FACTS.includes(f)),
  )
  return [...unread].map(
    (fact) =>
      `notice_requirement ${rule.key}: lead clock ${lead.key} chooses its length by the ${fact} fact, which notice planning cannot read`,
  )
}

export function clockShapeIssues(rules: PackRule[]): string[] {
  return [
    ...continuousIssues(rules),
    ...allowedAdjustmentIssues(rules),
    ...rules.flatMap((rule) =>
      rule.kind === 'notice_requirement'
        ? [...earliestBeforeIssues(rules, rule), ...leadLengthIssues(rules, rule)]
        : [],
    ),
  ]
}
