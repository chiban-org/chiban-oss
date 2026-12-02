import type { PackRule } from './manifest'

export function mapAmendmentIssues(rules: readonly PackRule[]): string[] {
  return rules.flatMap((r) =>
    r.kind === 'clock' && r.waiverConsent !== undefined && !r.waivable
      ? [`clock ${r.key}: waiverConsent needs waivable`]
      : [],
  )
}
