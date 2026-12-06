import { acceptedEvents, clockRulesOf } from './conditionReferences'
import type { PackManifestData } from './manifest'

export function acceptedEventIssues(m: PackManifestData): string[] {
  const accepted = acceptedEvents(m)
  return clockRulesOf(m)
    .filter((r) => r.anchorEvent !== undefined && !accepted.has(r.anchorEvent))
    .map((r) => `clock ${r.key}: anchorEvent ${r.anchorEvent} is not declared`)
}
