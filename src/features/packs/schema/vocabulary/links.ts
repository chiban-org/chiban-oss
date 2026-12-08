import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { LazyOnlyWhenSchema } from './conditionRef'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {}
export type Manifest = Record<never, never>
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {
  authorityBy: z
    .strictObject({
      cases: z
        .array(z.strictObject({ when: LazyOnlyWhenSchema, authority: z.string().min(1) }))
        .min(1),
      otherwise: z.string().min(1),
    })
    .optional(),
}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {
  decidesParent: z.literal(true).optional(),
}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

const PARENT_MOVING_EFFECTS: readonly string[] = ['decide_parent', 'amend_parent_conditions']
const DECIDED_STEP_TYPES: readonly string[] = ['staff_action', 'court_ruling']

type Effect = Readonly<Record<string, unknown>>

interface ParentMove {
  lifecycle: Lifecycle
  transition: LifecycleTransition
  effect: Effect
  linkTo: string | null
  linkFrom: string | null
}

function parentMoves(m: PackManifestData): ParentMove[] {
  const kinds = new Map((m.linkKinds ?? []).map((k) => [k.key, k]))
  return (m.lifecycles ?? []).flatMap((lifecycle) =>
    lifecycle.transitions.flatMap((transition) =>
      (transition.effects ?? [])
        .filter((e) => PARENT_MOVING_EFFECTS.includes(e.type))
        .map((effect) => {
          const kind = kinds.get(String(effect.link))
          return {
            lifecycle,
            transition,
            effect,
            linkTo: kind?.to ?? null,
            linkFrom: kind?.from ?? null,
          }
        }),
    ),
  )
}

function targetsOf(m: PackManifestData, move: ParentMove): [Lifecycle, LifecycleTransition][] {
  return (m.lifecycles ?? [])
    .filter((l) => l.caseKind === move.linkTo)
    .flatMap((l) =>
      l.transitions
        .filter((t) => t.key === move.effect.transition)
        .map((t): [Lifecycle, LifecycleTransition] => [l, t]),
    )
}

function outcomesOf(t: LifecycleTransition): readonly string[] {
  const outcomes = t.action.outcomes
  return Array.isArray(outcomes) ? outcomes.filter((o): o is string => typeof o === 'string') : []
}

function decideIssues(move: ParentMove, parent: Lifecycle, target: LifecycleTransition): string[] {
  const fired = `lifecycle ${parent.key}@${parent.version}: transition ${target.key} is fired by ${String(move.effect.type)}`
  if (!DECIDED_STEP_TYPES.includes(target.action.type)) {
    return [`${fired} but its step type is ${target.action.type}`]
  }
  const outcome = typeof move.effect.outcome === 'string' ? move.effect.outcome : undefined
  if (target.action.type !== 'court_ruling') {
    return outcome === undefined
      ? []
      : [`${fired} with outcome ${outcome}, which a staff action does not take`]
  }
  if (outcome === undefined) {
    if (move.transition.action.type !== 'court_ruling') {
      return [`${fired} from a move that is not a court ruling, so it must name an outcome`]
    }
    const offered = outcomesOf(target)
    return outcomesOf(move.transition)
      .filter((o) => !offered.includes(o))
      .map((o) => `${fired} from ${move.transition.key}, whose outcome ${o} it does not offer`)
  }
  return outcomesOf(target).includes(outcome)
    ? []
    : [`${fired} with outcome ${outcome}, which it does not offer`]
}

function moveIssues(m: PackManifestData, move: ParentMove): string[] {
  const at = `lifecycle ${move.lifecycle.key}@${move.lifecycle.version}: transition ${move.transition.key} effect ${String(move.effect.type)}`
  if (move.linkFrom === null) return []
  if (move.linkFrom !== move.lifecycle.caseKind) {
    return [
      `${at} links by ${String(move.effect.link)}, which does not run from ${move.lifecycle.caseKind}`,
    ]
  }
  const amending = move.effect.type === 'amend_parent_conditions'
  return [
    ...(amending && !carriesConditions(move.transition)
      ? [`${at} carries no conditions field to amend with`]
      : []),
    ...targetsOf(m, move).flatMap(([parent, target]) =>
      amending ? amendIssues(parent, target) : decideIssues(move, parent, target),
    ),
  ]
}

interface FieldShape {
  key: string
  type: string
  required: boolean
}

function fieldsOf(t: LifecycleTransition): readonly FieldShape[] {
  const fields = t.action.extraFields
  return Array.isArray(fields) ? (fields as FieldShape[]) : []
}

function hasField(t: LifecycleTransition, key: string, types: readonly string[]): boolean {
  return fieldsOf(t).some((f) => f.key === key && types.includes(f.type) && f.required)
}

function carriesConditions(t: LifecycleTransition): boolean {
  return (
    (t.action.type === 'body_vote' && t.action.conditions === true) ||
    fieldsOf(t).some((f) => f.key === 'conditions' && f.type === 'textarea')
  )
}

function amendIssues(parent: Lifecycle, target: LifecycleTransition): string[] {
  const recordOnly = target.action.type === 'staff_action' && target.to === undefined
  return recordOnly && hasField(target, 'conditions', ['textarea'])
    ? []
    : [
        `lifecycle ${parent.key}@${parent.version}: transition ${target.key} is fired by amend_parent_conditions but is not a record-only staff action with a required conditions field`,
      ]
}

const ROLE_KINDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['respondent', ['citation']],
  ['owner', ['enforcement_order', 'application']],
  ['applicant', ['application']],
])

function substituteIssues(at: string, l: Lifecycle, t: LifecycleTransition, e: Effect): string[] {
  const role = String(e.role)
  return [
    ...((ROLE_KINDS.get(role) ?? []).includes(l.caseKind)
      ? []
      : [`${at} substitutes the ${role}, which a ${l.caseKind} case does not name`]),
    ...(hasField(t, 'new_party_name', ['text']) && hasField(t, 'transferred_on', ['date'])
      ? []
      : [`${at} needs required fields new_party_name (text) and transferred_on (date)`]),
  ]
}

function childLinkIssues(m: PackManifestData, at: string, l: Lifecycle, e: Effect): string[] {
  const kinds = new Map((m.linkKinds ?? []).map((k) => [k.key, k]))
  const named = Array.isArray(e.links) ? e.links.map(String) : []
  return named.flatMap((key) => {
    const kind = kinds.get(key)
    if (kind === undefined) return [`${at} names link ${key}, which the pack does not declare`]
    return kind.to === l.caseKind
      ? []
      : [`${at} names link ${key}, which does not run to ${l.caseKind}`]
  })
}

function ownIssues(m: PackManifestData, l: Lifecycle, t: LifecycleTransition): string[] {
  return (t.effects ?? []).flatMap((e) => {
    const at = `lifecycle ${l.key}@${l.version}: transition ${t.key} effect ${e.type}`
    if (e.type === 'emit_on_children') return childLinkIssues(m, at, l, e)
    return e.type === 'substitute_party' ? substituteIssues(at, l, t, e) : []
  })
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
}

function conjuncts(when: unknown): string[] {
  return (Array.isArray(when) ? when : [when]).map(canonical)
}

function impliedBy(t: LifecycleTransition, when: unknown): boolean {
  if (t.when === undefined) return true
  const held = new Set(conjuncts(when))
  return conjuncts(t.when).every((c) => held.has(c))
}

interface AuthorityBy {
  cases: { when: unknown; authority: string }[]
  otherwise: string
}

function authorityByIssues(m: PackManifestData, l: Lifecycle): string[] {
  const declared = new Set([
    ...m.boardTypes.map((b) => b.key),
    ...(m.lifecycleRoles ?? []).map((r) => r.key),
    ...(m.authoritySlots ?? []).map((a) => a.key),
  ])
  return l.states.flatMap((state) => {
    const by = state.authorityBy as AuthorityBy | undefined
    if (by === undefined) return []
    const at = `lifecycle ${l.key}@${l.version}: state ${state.key}`
    const leaving = l.transitions.filter((t) => [t.from].flat().includes(state.key))
    const caseAuthorities = by.cases.map((c) => c.authority)
    const named = [...new Set([...caseAuthorities, by.otherwise])]
    return [
      ...(state.authority === undefined ? [] : [`${at} declares both authority and authorityBy`]),
      ...named
        .filter((a) => !declared.has(a))
        .map((a) => `${at} authorityBy names undeclared authority ${a}`),
      ...by.cases.flatMap((c) =>
        leaving.some((t) => t.actors.includes(c.authority) && impliedBy(t, c.when))
          ? []
          : [`${at} authorityBy gives ${c.authority} no move it may take when its case holds`],
      ),
      ...(leaving.some((t) => t.actors.includes(by.otherwise))
        ? []
        : [`${at} authorityBy gives ${by.otherwise} no move`]),
      ...leaving
        .filter(
          (t) =>
            t.actors.includes(by.otherwise) &&
            !t.actors.some((a) => caseAuthorities.includes(a)) &&
            t.when === undefined,
        )
        .map(
          (t) =>
            `${at}: transition ${t.key} lets ${by.otherwise} act with no when, so it is offered when a case holds`,
        ),
    ]
  })
}

export function issues(m: PackManifestData): string[] {
  return [
    ...(m.lifecycles ?? []).flatMap((l) => authorityByIssues(m, l)),
    ...parentMoves(m).flatMap((move) => moveIssues(m, move)),
    ...(m.lifecycles ?? []).flatMap((l) => l.transitions.flatMap((t) => ownIssues(m, l, t))),
  ]
}

export function transitionKeyRefs(lifecycle: Lifecycle, m: PackManifestData): TransitionKeyRef[] {
  return parentMoves(m)
    .filter((move) => move.linkTo === lifecycle.caseKind)
    .map((move) => ({
      key: String(move.effect.transition),
      site: `the ${String(move.effect.type)} effect of ${move.lifecycle.key} ${move.transition.key}`,
    }))
}

export function emittedEvents(m: PackManifestData): string[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      (t.effects ?? []).flatMap((e) => (e.type === 'emit_on_children' ? [String(e.event)] : [])),
    ),
  )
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
