import type { CountingPolicy } from './counting'
import type { PackRule } from './manifest'

interface ProfiledPack {
  manifest: { rules: readonly PackRule[] }
  countingProfiles?: Readonly<Record<string, CountingPolicy>>
}

export function countingProfileIssuesByRule(
  pack: ProfiledPack,
): { rule: number; message: string }[] {
  const declared = new Set(Object.keys(pack.countingProfiles ?? {}))
  return pack.manifest.rules.flatMap((r, rule) =>
    r.kind === 'clock' && r.countingProfile !== undefined && !declared.has(r.countingProfile)
      ? [{ rule, message: `rule ${r.key}: counting profile ${r.countingProfile} is not declared` }]
      : [],
  )
}

export function countingProfileIssues(pack: ProfiledPack): string[] {
  return countingProfileIssuesByRule(pack).map((i) => i.message)
}
