import type { PackRule } from './manifest'

export function townTargetIssues(rules: readonly PackRule[]): string[] {
  const settings = new Set(rules.filter((r) => r.kind === 'town_setting').map((r) => r.key))
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.length.unit !== 'none' || r.length.townTarget === undefined) {
      return []
    }
    const { setting } = r.length.townTarget
    return settings.has(setting)
      ? []
      : [`clock ${r.key} townTarget ${setting} is not a town_setting`]
  })
}
