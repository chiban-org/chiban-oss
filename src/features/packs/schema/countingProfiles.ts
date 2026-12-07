import type { StatePack } from './statePack'

export function countingProfileIssues(
  pack: Pick<StatePack, 'manifest' | 'countingProfiles'>,
): string[] {
  const declared = new Set(Object.keys(pack.countingProfiles ?? {}))
  return pack.manifest.rules.flatMap((r) =>
    r.kind === 'clock' && r.countingProfile !== undefined && !declared.has(r.countingProfile)
      ? [`rule ${r.key}: counting profile ${r.countingProfile} is not declared`]
      : [],
  )
}
