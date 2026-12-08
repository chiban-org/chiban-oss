import { ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import type { PackManifestData } from '@/features/packs/schema/manifest'
import { RESERVED_EVENTS } from '@/features/packs/schema/reservedEvents'
import type { ClockRule } from '@/features/packs/schema/rules'

type RestartingRule = Pick<ClockRule, 'restartOn'>

export function restartsOn(rule: RestartingRule, eventKey: string): boolean {
  return rule.restartOn?.includes(eventKey) ?? false
}

function clockRules(m: PackManifestData): ClockRule[] {
  return m.rules.filter((r): r is ClockRule => r.kind === 'clock')
}

export function restartEvents(m: PackManifestData): string[] {
  return clockRules(m).flatMap((r) => r.restartOn ?? [])
}

export function knownEventKeys(m: PackManifestData): ReadonlySet<string> {
  return new Set([
    ...(m.events ?? []).map((e) => e.key),
    ...Object.values(ENGINE_EVENTS).flat(),
    ...RESERVED_EVENTS,
  ])
}

export function restartIssues(m: PackManifestData): string[] {
  const known = knownEventKeys(m)
  return clockRules(m).flatMap((r) =>
    (r.restartOn ?? [])
      .filter((key) => !known.has(key))
      .map((key) => `clock ${r.key} restarts on event ${key}, which the pack does not declare`),
  )
}
