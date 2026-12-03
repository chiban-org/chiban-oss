import type { PackRule } from './manifest'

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

export function followUpIssues(rules: PackRule[]): string[] {
  return [...recurrenceIssues(rules), ...reviewNoticeIssues(rules)]
}
