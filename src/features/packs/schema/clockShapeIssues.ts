import type { PackRule } from './manifest'

function continuousIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.continuous !== true) return []
    const countsInDays = r.length.unit === 'days' && !('earlierOfNextRegularMeeting' in r.length)
    return countsInDays ? [] : [`clock ${r.key} is continuous and must count in days`]
  })
}

export function clockShapeIssues(rules: PackRule[]): string[] {
  return [...continuousIssues(rules)]
}
