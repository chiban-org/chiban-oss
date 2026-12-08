import { knownEventKeys } from '@/features/lifecycle/clocks/restartRule'
import {
  type CountFact,
  CountFactSchema,
  countText,
  eventOf,
  stepTypeOf,
} from '@/features/lifecycle/facts/vocabulary/count'
import { otherCaseConditionsIn } from '@/features/lifecycle/vocabulary/otherCases/conditions'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [CountFactSchema] as const
export type Fact = CountFact
export const FACT_NAMES = ['count'] as const

function countsIn(m: PackManifestData): CountFact[] {
  return otherCaseConditionsIn(m).filter((c): c is CountFact => c.fact === 'count')
}

function stepTypesUsed(m: PackManifestData): ReadonlySet<string> {
  return new Set((m.lifecycles ?? []).flatMap((l) => l.transitions.map((t) => t.action.type)))
}

function countIssues(m: PackManifestData, fact: CountFact): string[] {
  const out: string[] = []
  const event = eventOf(fact)
  if (event !== null && !knownEventKeys(m).has(event)) {
    out.push(`count names event ${event}, which the pack does not declare`)
  }
  const step = stepTypeOf(fact)
  if (step !== null && !stepTypesUsed(m).has(step)) {
    out.push(`count names step type ${step}, which no lifecycle move uses`)
  }
  const kinds = new Set((m.linkKinds ?? []).map((k) => k.key))
  for (const link of fact.links ?? []) {
    if (!kinds.has(link)) out.push(`count names link ${link}, which the pack does not declare`)
  }
  return out
}

export function issues(m: PackManifestData): string[] {
  return [...new Set(countsIn(m).flatMap((fact) => countIssues(m, fact)))]
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(m: PackManifestData): string[] {
  return countsIn(m).flatMap((fact) => eventOf(fact) ?? [])
}

export function factText(cond: FactCondition): string | undefined {
  if (cond.fact === 'count') return countText(cond)
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
