import type { ClockLength, FactCondition, OnlyWhen } from '../factConditions'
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
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

type Action = Readonly<Record<string, unknown>>

interface VoteMove {
  where: string
  caseKind: string
  transition: LifecycleTransition
  action: Action
}

function voteMoves(m: PackManifestData): VoteMove[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions
      .filter((t) => t.action.type === 'body_vote')
      .map((t) => ({
        where: `Lifecycle ${l.key}@${String(l.version)} move ${t.key}`,
        caseKind: l.caseKind,
        transition: t,
        action: t.action,
      })),
  )
}

function noMajorityIssues(move: VoteMove): string[] {
  if (move.action.noMajority !== true || (move.transition.emits ?? []).length === 0) return []
  return [
    `${move.where} offers no majority but emits ${(move.transition.emits ?? []).join(', ')} on every outcome; list them under outcomeEmits for the outcomes that decide.`,
  ]
}

const DIRECTED = [
  ['conditionsFrom', 'conditions'],
  ['outcomeFrom', 'outcome'],
] as const

function directedIssues(m: PackManifestData, move: VoteMove): string[] {
  return DIRECTED.flatMap(([param, noun]) => {
    const link = (move.action[param] as { link?: string } | undefined)?.link
    if (link === undefined) return []
    const kind = (m.linkKinds ?? []).find((k) => k.key === link)
    if (kind?.to === move.caseKind) return []
    return [
      `${move.where} takes its ${noun} from link ${link}, which is not a link kind into this case.`,
    ]
  })
}

export function issues(m: PackManifestData): string[] {
  return voteMoves(m).flatMap((move) => [...noMajorityIssues(move), ...directedIssues(m, move)])
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

function conditionsOf(when: OnlyWhen | undefined): FactCondition[] {
  if (when === undefined) return []
  return (Array.isArray(when) ? when : [when]).flatMap((c) =>
    c.fact === 'atLeast' ? c.of.flatMap((inner) => conditionsOf(inner)) : [c],
  )
}

function voteConditions(action: Action): FactCondition[] {
  const listed = (key: string) => (action[key] as { when?: OnlyWhen }[] | undefined) ?? []
  return [...listed('thresholds'), ...listed('outcomeRules')].flatMap((entry) =>
    conditionsOf(entry.when),
  )
}

export function usedEvents(m: PackManifestData): string[] {
  return voteMoves(m)
    .flatMap((move) => voteConditions(move.action))
    .flatMap((c) => (c.fact === 'event' || c.fact === 'eventDate' ? [c.event] : []))
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
