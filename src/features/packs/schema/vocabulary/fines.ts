import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'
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
export const HOLD_KIND_FIELDS = {
  pausesFineAccrual: z.literal(true).optional(),
}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

const FINED_KIND = 'enforcement_case'
const INSTRUMENT_KIND = 'recorded_instrument'

function moneyFieldOf(t: LifecycleTransition, key: string): boolean {
  const fields = (t.action.extraFields as { key: string; type: string }[] | undefined) ?? []
  return fields.some((f) => f.key === key && f.type === 'money')
}

function reduceIssues(where: string, lifecycle: Lifecycle, t: LifecycleTransition, field: string) {
  const out: string[] = []
  if (lifecycle.caseKind !== FINED_KIND)
    out.push(`${where} reduces a fine off an enforcement case.`)
  if (!moneyFieldOf(t, field)) {
    out.push(
      `${where} reads the reduced fine from ${field}, which is not a money field of the move.`,
    )
  }
  return out
}

function amountIssues(
  where: string,
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  amount: unknown,
): string[] {
  if (amount === 'fine_due') {
    return lifecycle.caseKind === FINED_KIND
      ? []
      : [`${where} records the fine due off an enforcement case.`]
  }
  const field = (amount as { field: string }).field
  return moneyFieldOf(t, field)
    ? []
    : [`${where} reads the amount from ${field}, which is not a money field of the move.`]
}

function instrumentIssues(
  m: PackManifestData,
  where: string,
  lifecycle: Lifecycle,
  effect: Readonly<Record<string, unknown>>,
): string[] {
  const out: string[] = []
  const target = (m.lifecycles ?? []).find((l) => l.key === effect.lifecycle)
  if (target?.caseKind !== INSTRUMENT_KIND) {
    out.push(
      `${where} records on lifecycle ${String(effect.lifecycle)}, which is not a recorded instrument lifecycle of the pack.`,
    )
  }
  const link = (m.linkKinds ?? []).find((k) => k.key === effect.link)
  if (link?.from !== INSTRUMENT_KIND || link.to !== lifecycle.caseKind) {
    out.push(
      `${where} links by ${String(effect.link)}, which is not a link kind from a recorded instrument to this case.`,
    )
  }
  return out
}

function transitionIssues(
  m: PackManifestData,
  lifecycle: Lifecycle,
  t: LifecycleTransition,
): string[] {
  const where = `Lifecycle ${lifecycle.key}@${String(lifecycle.version)} move ${t.key}`
  return (t.effects ?? []).flatMap((effect) => {
    if (effect.type === 'reduce_fine') {
      return reduceIssues(where, lifecycle, t, effect.toField as string)
    }
    if (effect.type === 'record_instrument') {
      return [
        ...instrumentIssues(m, where, lifecycle, effect),
        ...amountIssues(where, lifecycle, t, effect.amount),
      ]
    }
    return []
  })
}

export function issues(m: PackManifestData): string[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) => transitionIssues(m, l, t)),
  )
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(_m: PackManifestData): string[] {
  return []
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
