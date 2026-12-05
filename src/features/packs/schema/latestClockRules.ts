import type { ClockRule } from './rules'

export function latestClockRules(rules: readonly ClockRule[]): ClockRule[] {
  const best = new Map<string, ClockRule>()
  for (const r of rules) {
    const held = best.get(r.key)
    if (held === undefined || r.version > held.version) best.set(r.key, r)
  }
  return [...best.values()]
}
