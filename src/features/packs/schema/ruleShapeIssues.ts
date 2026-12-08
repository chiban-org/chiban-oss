import type { PackRule } from './manifest'
import type { PackRoles } from './roles'

export function deliveryIssues(rules: PackRule[]): string[] {
  const clockByKey = new Map(
    rules.flatMap((r) => (r.kind === 'clock' ? [[r.key, r] as const] : [])),
  )
  return rules.flatMap((r) => {
    if (r.kind !== 'decision_delivery') return []
    const due = clockByKey.get(r.dueRuleKey)
    const valid = due?.clockType === 'action_due' && due.startEvent === 'board_vote'
    return valid
      ? []
      : [
          `decision_delivery ${r.key} dueRuleKey ${r.dueRuleKey} must be an action_due clock started by board_vote`,
        ]
  })
}

export function receiptStageIssues(rules: PackRule[]): string[] {
  const clockByKey = new Map(
    rules.flatMap((r) => (r.kind === 'clock' ? [[r.key, r] as const] : [])),
  )
  return rules.flatMap((r) => {
    if (r.kind !== 'notice_requirement' || r.stage !== 'on_receipt') return []
    const lead = clockByKey.get(r.leadRuleKey)
    const valid = lead?.direction === 'after' && lead.startEvent === 'application_received'
    return valid
      ? []
      : [
          `notice_requirement ${r.key} is on_receipt and its lead clock ${r.leadRuleKey} must count after application_received`,
        ]
  })
}

export function cureIssues(rules: PackRule[]): string[] {
  const byKey = new Map(rules.map((r) => [r.key, r] as const))
  return rules.flatMap((r) => {
    if (r.kind !== 'cure_notice') return []
    const issues: string[] = []
    const cure = byKey.get(r.cureRuleKey)
    if (
      cure?.kind !== 'clock' ||
      cure.clockType !== 'action_due' ||
      cure.startEvent !== 'cure_notice_sent'
    ) {
      issues.push(
        `cure_notice ${r.key} cureRuleKey ${r.cureRuleKey} must be an action_due clock started by cure_notice_sent`,
      )
    }
    if (r.penaltyRuleKey !== null && byKey.get(r.penaltyRuleKey)?.kind !== 'civil_penalty') {
      issues.push(
        `cure_notice ${r.key} penaltyRuleKey ${r.penaltyRuleKey} must be a civil_penalty rule`,
      )
    }
    return issues
  })
}

export function penaltyRoleIssues(roles: PackRoles, rules: PackRule[]): string[] {
  const key = roles.rules.enforcementPenalty
  if (key === null) return []
  const rule = rules.find((r) => r.key === key)
  return rule === undefined || rule.kind === 'civil_penalty'
    ? []
    : [`role rules.enforcementPenalty ${key} must be a civil_penalty rule`]
}

export function settingClockIssues(rules: PackRule[]): string[] {
  const kindByKey = new Map(rules.map((r) => [r.key, r.kind]))
  const issues: string[] = []
  for (const r of rules) {
    if (r.kind !== 'clock') continue
    if (r.consequence.kind === 'void_unless_recorded' && r.clockType !== 'action_due') {
      issues.push(`clock ${r.key} is void_unless_recorded and must be an action_due clock`)
    }
    if (!('fromSetting' in r.length)) {
      if (r.overridePolicy.policy === 'delegated_choice') {
        issues.push(
          `clock ${r.key} uses delegated_choice; read a town_setting through length.fromSetting`,
        )
      }
    } else if (kindByKey.get(r.length.fromSetting) !== 'town_setting') {
      issues.push(`clock ${r.key} fromSetting ${r.length.fromSetting} is not a town_setting`)
    }
  }
  return issues
}
