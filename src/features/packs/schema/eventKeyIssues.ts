import { clockFactConditions } from './clockFacts'
import { acceptedEvents, clockRulesOf, conditionIssues } from './conditionReferences'
import { RUNNER_FACTS } from './factConditions'
import type { PackManifestData } from './manifest'
import type { ClockRule } from './rules'
import { isLegacyEngineEvent } from './startEvents'

const RUNNER_FACT_NAMES: readonly string[] = RUNNER_FACTS

function satisfierKeys(rule: ClockRule): string[] {
  if (rule.satisfiedBy === undefined) return []
  return Array.isArray(rule.satisfiedBy) ? rule.satisfiedBy : rule.satisfiedBy.allOf
}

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
    ...satisfierKeys(rule)
      .filter((key) => !accepted.has(key))
      .map((key) => `clock ${rule.key} is satisfied by event ${key}, which nothing emits`),
  ]
}

function firstSatisfierFlag(rule: ClockRule): string | undefined {
  if (rule.satisfiedByDecision === true) return 'satisfiedByDecision'
  if (rule.satisfiedByInspection === true) return 'satisfiedByInspection'
  if (rule.satisfiedByCompletion === true) return 'satisfiedByCompletion'
  if (rule.satisfiedByRecommendation === true) return 'satisfiedByRecommendation'
  return undefined
}

function formIssues(rule: ClockRule): string[] {
  const flag = firstSatisfierFlag(rule)
  const both =
    rule.satisfiedBy !== undefined && flag !== undefined
      ? [`clock ${rule.key} uses satisfiedBy and ${flag}; use one form`]
      : []
  const usesRunnerFact = clockFactConditions(rule).some((c) => RUNNER_FACT_NAMES.includes(c.fact))
  const legacyStart =
    usesRunnerFact && isLegacyEngineEvent(rule.startEvent)
      ? [
          `clock ${rule.key} uses an event, clock, eventDate or switch fact and starts on ${rule.startEvent}, which only engine code emits`,
        ]
      : []
  return [...both, ...legacyStart]
}

function conditionReferenceIssues(rule: ClockRule, m: PackManifestData): string[] {
  const where = `clock ${rule.key}`
  const cancelledWhen =
    typeof rule.cancelledBy === 'object' ? conditionIssues(where, rule.cancelledBy.onlyWhen, m) : []
  const cases =
    'cases' in rule.length
      ? rule.length.cases.flatMap((c) => conditionIssues(where, c.when, m))
      : []
  return [...conditionIssues(where, rule.onlyWhen, m), ...cancelledWhen, ...cases]
}

export function eventKeyIssues(m: PackManifestData): string[] {
  const accepted = acceptedEvents(m)
  return clockRulesOf(m).flatMap((rule) => [
    ...referenceIssues(rule, accepted),
    ...formIssues(rule),
    ...conditionReferenceIssues(rule, m),
  ])
}
