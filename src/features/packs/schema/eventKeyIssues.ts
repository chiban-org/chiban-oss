import { ENGINE_FEATURE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import { clockFactConditions } from './clockFacts'
import { acceptedEvents, clockRulesOf, conditionIssues } from './conditionReferences'
import { RUNNER_FACTS } from './factConditions'
import { guardIssues } from './lifecycleFactIssues'
import type { PackManifestData } from './manifest'
import { type ClockRule, satisfierEvents } from './rules'

const RUNNER_FACT_NAMES: readonly string[] = RUNNER_FACTS

function cancelEvent(rule: ClockRule): string | null {
  if (rule.cancelledBy === undefined) return null
  return typeof rule.cancelledBy === 'string' ? rule.cancelledBy : rule.cancelledBy.event
}

function referenceIssues(rule: ClockRule, accepted: ReadonlySet<string>): string[] {
  const cancelled = cancelEvent(rule)
  return [
    ...(accepted.has(rule.startEvent)
      ? []
      : [`clock ${rule.key} starts on event ${rule.startEvent}, which nothing emits`]),
    ...(cancelled === null || accepted.has(cancelled)
      ? []
      : [`clock ${rule.key} is cancelled by event ${cancelled}, which nothing emits`]),
    ...satisfierEvents(rule.satisfiedBy)
      .filter((key) => !accepted.has(key))
      .map((key) => `clock ${rule.key} is satisfied by event ${key}, which nothing emits`),
  ]
}

function legacyStartIssues(rule: ClockRule): string[] {
  const usesRunnerFact = clockFactConditions(rule).some((c) => RUNNER_FACT_NAMES.includes(c.fact))
  if (!usesRunnerFact || !ENGINE_FEATURE_EVENTS.includes(rule.startEvent)) return []
  return [
    `clock ${rule.key} uses an event, clock, eventDate or switch fact and starts on ${rule.startEvent}, which only engine code emits`,
  ]
}

function conditionReferenceIssues(rule: ClockRule, m: PackManifestData): string[] {
  const where = `clock ${rule.key}`
  const conditions = [
    rule.onlyWhen,
    ...(typeof rule.cancelledBy === 'object' ? [rule.cancelledBy.onlyWhen] : []),
    ...('cases' in rule.length ? rule.length.cases.map((c) => c.when) : []),
  ]
  return conditions.flatMap((when) => [
    ...conditionIssues(where, when, m),
    ...guardIssues(where, when, m),
  ])
}

export function eventKeyIssues(m: PackManifestData): string[] {
  const accepted = acceptedEvents(m)
  return clockRulesOf(m).flatMap((rule) => [
    ...referenceIssues(rule, accepted),
    ...legacyStartIssues(rule),
    ...conditionReferenceIssues(rule, m),
  ])
}
