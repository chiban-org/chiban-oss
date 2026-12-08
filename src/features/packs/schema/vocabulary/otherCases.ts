import { z } from 'zod'
import { knownEventKeys } from '@/features/lifecycle/clocks/restartRule'
import {
  type CountFact,
  CountFactSchema,
  countText,
  eventOf,
  stepTypeOf,
} from '@/features/lifecycle/facts/vocabulary/count'
import {
  type HistoryFact,
  HistoryFactSchema,
  historyText,
  type SumFact,
  SumFactSchema,
  sumText,
} from '@/features/lifecycle/facts/vocabulary/history'
import { otherCaseConditionsIn } from '@/features/lifecycle/vocabulary/otherCases/conditions'
import {
  type PartyKind,
  PartyKindSchema,
  type RegisteredPartyFact,
  RegisteredPartyFactSchema,
  registeredPartyText,
} from '@/features/lifecycle/vocabulary/otherCases/partyFact'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = { partyKinds: z.array(PartyKindSchema).optional() }
export interface Manifest {
  partyKinds?: PartyKind[]
}
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [
  CountFactSchema,
  HistoryFactSchema,
  SumFactSchema,
  RegisteredPartyFactSchema,
] as const
export type Fact = CountFact | HistoryFact | SumFact | RegisteredPartyFact
export const FACT_NAMES = ['count', 'history', 'sum', 'registeredParty'] as const

function countsIn(m: PackManifestData): CountFact[] {
  return otherCaseConditionsIn(m).filter((c): c is CountFact => c.fact === 'count')
}

function overOtherCasesIn(m: PackManifestData): (HistoryFact | SumFact)[] {
  return otherCaseConditionsIn(m).filter(
    (c): c is HistoryFact | SumFact => c.fact === 'history' || c.fact === 'sum',
  )
}

function eventsRead(m: PackManifestData): string[] {
  return [
    ...countsIn(m).flatMap((fact) => eventOf(fact) ?? []),
    ...overOtherCasesIn(m).flatMap((fact) => fact.where?.event ?? []),
  ]
}

function stepTypesUsed(m: PackManifestData): ReadonlySet<string> {
  return new Set((m.lifecycles ?? []).flatMap((l) => l.transitions.map((t) => t.action.type)))
}

function countIssues(m: PackManifestData, fact: CountFact): string[] {
  const out: string[] = []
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

function eventIssues(m: PackManifestData): string[] {
  const known = knownEventKeys(m)
  return eventsRead(m)
    .filter((event) => !known.has(event))
    .map((event) => `a fact over other cases names event ${event}, which the pack does not declare`)
}

function partyKindIssues(m: PackManifestData): string[] {
  const keys = (m.partyKinds ?? []).map((k) => k.key)
  const repeated = keys.filter((key, i) => keys.indexOf(key) !== i)
  const out = repeated.map((key) => `party kind ${key} is declared twice`)
  const readsParties = otherCaseConditionsIn(m).some(
    (c) =>
      c.fact === 'registeredParty' ||
      (c.fact === 'history' && (c as HistoryFact).match === 'registered_party'),
  )
  if (readsParties && keys.length === 0) {
    out.push('a condition reads a registered party, but the pack declares no party kinds')
  }
  return out
}

export function issues(m: PackManifestData): string[] {
  return [
    ...new Set([
      ...eventIssues(m),
      ...countsIn(m).flatMap((fact) => countIssues(m, fact)),
      ...partyKindIssues(m),
    ]),
  ]
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(m: PackManifestData): string[] {
  return eventsRead(m)
}

export function factText(cond: FactCondition): string | undefined {
  if (cond.fact === 'count') return countText(cond)
  if (cond.fact === 'history') return historyText(cond)
  if (cond.fact === 'sum') return sumText(cond)
  if (cond.fact === 'registeredParty') return registeredPartyText(cond)
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
