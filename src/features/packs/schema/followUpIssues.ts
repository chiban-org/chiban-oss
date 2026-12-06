import type { ReservedEvent } from './lifecycle'
import type { PackManifestData, PackRule } from './manifest'
import { type ClockRule, satisfierEvents } from './rules'

const FINAL_ACTION = 'final_action_taken'
const DECIDED: ReservedEvent = 'decided'
const FOLLOW_UP_ROLES = ['restrictionCertificate', 'officialMapUpdate'] as const

const REVIEW_EVENT = 'review_hearing_scheduled'

function recurrenceIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.recurrence === undefined) return []
    const issues: string[] = []
    if (r.clockType !== 'action_due' || r.startEvent !== 'permit_issued') {
      issues.push(
        `clock ${r.key} has a recurrence and must be an action_due clock started by permit_issued`,
      )
    }
    if (
      r.consequence.kind === 'lapse' ||
      r.consequence.kind === 'void_unless_recorded' ||
      r.consequence.kind === 'by_operation_of_law'
    ) {
      issues.push(
        `clock ${r.key} has a recurrence and must not lapse, void or decide by operation of law`,
      )
    }
    return issues
  })
}

function reviewNoticeIssues(rules: PackRule[]): string[] {
  const noticeClocks = rules.flatMap((r) =>
    r.kind === 'clock' && r.startEvent === REVIEW_EVENT ? [r] : [],
  )
  const shape = noticeClocks
    .filter((r) => r.clockType !== 'notice_lead' || r.direction !== 'before')
    .map(
      (r) =>
        `clock ${r.key} starts at ${REVIEW_EVENT} and must be a before-direction notice_lead clock`,
    )
  const keys = new Set(noticeClocks.map((r) => r.key))
  const several = keys.size > 1 ? [`more than one notice_lead clock starts at ${REVIEW_EVENT}`] : []
  return [...shape, ...several]
}

function latestRule(rules: PackRule[], key: string): PackRule | undefined {
  return rules
    .filter((r) => r.key === key)
    .reduce<PackRule | undefined>(
      (a, r) => (a === undefined || r.version > a.version ? r : a),
      undefined,
    )
}

function cancelledByFinalAction(rule: ClockRule): boolean {
  const by = rule.cancelledBy
  return by === FINAL_ACTION || (typeof by === 'object' && by.event === FINAL_ACTION)
}

function followUpRuleProblems(rule: PackRule): string[] {
  if (
    rule.kind !== 'clock' ||
    rule.clockType !== 'action_due' ||
    rule.startEvent !== FINAL_ACTION
  ) {
    return [`must be an action_due clock started by ${FINAL_ACTION}`]
  }
  return [
    ...(cancelledByFinalAction(rule)
      ? []
      : [`must be cancelled by ${FINAL_ACTION} so a later final action restarts it`]),
    ...(rule.consequence.kind === 'none_stated' ? [] : ['must state no consequence (none_stated)']),
    ...(satisfierEvents(rule.satisfiedBy).includes(DECIDED)
      ? [`must not be met by ${DECIDED}`]
      : []),
  ]
}

function followUpRoleIssues(m: Pick<PackManifestData, 'rules' | 'roles'>): string[] {
  return FOLLOW_UP_ROLES.flatMap((role) => {
    const key = m.roles.rules[role]
    const rule = key === null ? undefined : latestRule(m.rules, key)
    if (rule === undefined) return []
    return followUpRuleProblems(rule).map(
      (problem) => `role rules.${role} names ${rule.key}, which ${problem}`,
    )
  })
}

export function followUpIssues(m: Pick<PackManifestData, 'rules' | 'roles'>): string[] {
  return [...followUpRoleIssues(m), ...recurrenceIssues(m.rules), ...reviewNoticeIssues(m.rules)]
}
