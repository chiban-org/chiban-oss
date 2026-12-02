import type { PackRule } from './manifest'

export function clockShapeIssues(rules: PackRule[]): string[] {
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
