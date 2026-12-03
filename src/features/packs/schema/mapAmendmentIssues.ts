import { ALLOWED_METHODS } from '@/features/notices/proofMethods'
import type { PackRule } from './manifest'

function proofMethodIssues(r: PackRule): string[] {
  if (r.kind !== 'notice_requirement' || r.proofMethods === undefined) return []
  const channels = typeof r.channel === 'string' ? [r.channel] : r.channel.townChoice
  const outside = r.proofMethods.some((m) => !channels.every((c) => ALLOWED_METHODS[c].includes(m)))
  return outside ? [`notice ${r.key}: proofMethods outside the channel`] : []
}

export function mapAmendmentIssues(rules: readonly PackRule[]): string[] {
  return rules.flatMap((r) => [
    ...(r.kind === 'clock' && r.waiverConsent !== undefined && !r.waivable
      ? [`clock ${r.key}: waiverConsent needs waivable`]
      : []),
    ...proofMethodIssues(r),
  ])
}
