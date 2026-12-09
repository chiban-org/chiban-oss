import { z } from 'zod'
import type { ClockLength, FactCondition, OnlyWhen } from '../factConditions'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export interface SeatClass {
  key: string
  label: string
}

export const SeatClassSchema = z.strictObject({ key: z.string().min(1), label: z.string().min(1) })

export function seatClassLabel(classes: readonly SeatClass[] | undefined, key: string): string {
  return (classes ?? []).find((c) => c.key === key)?.label ?? key
}

export const MANIFEST_FIELDS = {
  seatClasses: z.array(SeatClassSchema).min(1).optional(),
}
export type Manifest = { seatClasses?: SeatClass[] }
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

type Action = Readonly<Record<string, unknown>>

const NO_MAJORITY = 'no_majority'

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

function movesOnNoMajority(to: LifecycleTransition['to']): boolean {
  if (typeof to === 'string') return true
  return to !== undefined && Object.hasOwn(to, NO_MAJORITY) && to[NO_MAJORITY] !== null
}

function noMajorityIssues(move: VoteMove): string[] {
  if (move.action.noMajority !== true) return []
  const emits = move.transition.emits ?? []
  return [
    ...(emits.length === 0
      ? []
      : [
          `${move.where} offers no majority but emits ${emits.join(', ')} on every outcome; list them under outcomeEmits for the outcomes that decide.`,
        ]),
    ...(movesOnNoMajority(move.transition.to)
      ? [
          `${move.where} offers no majority, so its to must map no_majority to null: a vote with no majority records the move and leaves the case where it is.`,
        ]
      : []),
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

function seatIssues(m: PackManifestData, move: VoteMove): string[] {
  const declared = new Set(((m as Manifest).seatClasses ?? []).map((c) => c.key))
  const excluded = (move.action.excludeSeats as { seatClass: string }[] | undefined) ?? []
  return excluded
    .filter((e) => !declared.has(e.seatClass))
    .map(
      (e) => `${move.where} excludes seat class ${e.seatClass}, which the pack does not declare.`,
    )
}

function memberVotesFieldIssues(move: VoteMove): string[] {
  const takesMemberVotes =
    move.action.excludeSeats !== undefined || move.action.extraterritorialVotes !== undefined
  const fields = (move.action.extraFields as { key?: string }[] | undefined) ?? []
  if (!takesMemberVotes || !fields.some((f) => f.key === 'member_votes')) return []
  return [`${move.where} declares a field member_votes, which the member votes of this vote use.`]
}

function duplicateSeatClasses(m: PackManifestData): string[] {
  const keys = ((m as Manifest).seatClasses ?? []).map((c) => c.key)
  return keys
    .filter((key, i) => keys.indexOf(key) !== i)
    .map((key) => `duplicate seat class ${key}`)
}

export function issues(m: PackManifestData): string[] {
  return [
    ...duplicateSeatClasses(m),
    ...voteMoves(m).flatMap((move) => [
      ...noMajorityIssues(move),
      ...directedIssues(m, move),
      ...seatIssues(m, move),
      ...memberVotesFieldIssues(move),
    ]),
  ]
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

function isEntry(value: unknown): value is { when?: unknown } {
  return typeof value === 'object' && value !== null
}

function conditionsOf(when: unknown): FactCondition[] {
  const listed: unknown[] = Array.isArray(when) ? when : [when]
  return listed.filter(isEntry).flatMap((entry) => {
    const c = entry as FactCondition
    if (c.fact !== 'atLeast') return [c]
    const of: unknown = c.of
    return Array.isArray(of) ? of.flatMap((inner: unknown) => conditionsOf(inner)) : []
  })
}

function voteConditions(action: Action): FactCondition[] {
  const listed = (key: string) => {
    const value: unknown = action[key]
    return Array.isArray(value) ? value.filter(isEntry) : []
  }
  const extraterritorial: unknown = action.extraterritorialVotes
  return [
    ...listed('thresholds'),
    ...listed('outcomeRules'),
    ...listed('excludeSeats'),
    ...(isEntry(extraterritorial) ? [extraterritorial] : []),
  ].flatMap((entry) => conditionsOf(entry.when))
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
