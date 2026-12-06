import type { PackRule } from './manifest'
import { type ClockRule, satisfierEvents } from './rules'

const MET_ON_INSPECTION = ['inspection_passed', 'inspection_recorded']
const ISSUANCE_STARTS = ['permit_issued', 'issued']
const MET_ON_COMPLETION = 'application_completed'
const RECEIPT_STARTS = ['application_received', 'received']

function startIssues(rule: ClockRule, events: readonly string[], starts: string[]): string[] {
  if (starts.includes(rule.startEvent)) return []
  const allowed = starts.join(' or ')
  return satisfierEvents(rule.satisfiedBy)
    .filter((event) => events.includes(event))
    .map((event) => `clock ${rule.key} is met by ${event} and must start at ${allowed}`)
}

export function triggeredClockIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock') return []
    return [
      ...startIssues(r, MET_ON_INSPECTION, ISSUANCE_STARTS),
      ...startIssues(r, [MET_ON_COMPLETION], RECEIPT_STARTS),
      ...(r.onlyIfHearingScheduled === true && r.startEvent !== 'application_accepted'
        ? [`clock ${r.key} is onlyIfHearingScheduled and must start at application_accepted`]
        : []),
    ]
  })
}
