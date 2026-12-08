import { EFFECT_KEYS } from '@/features/lifecycle/effects/params'
import { STEP_TYPE_KEYS } from '@/features/lifecycle/steps/params'
import type { StatePack } from '@/features/packs/schema'
import {
  VOCABULARY_CLOCK_RULE_FIELDS,
  VOCABULARY_EVENT_FIELDS,
  VOCABULARY_HOLD_KIND_FIELDS,
  VOCABULARY_LINK_KIND_FIELDS,
  VOCABULARY_MANIFEST_FIELDS,
  VOCABULARY_STATE_FIELDS,
  VOCABULARY_TRANSITION_FIELDS,
} from '@/features/packs/schema/vocabulary'

export interface VocabularyUse {
  stepTypes: Set<string>
  effects: Set<string>
  facts: Set<string>
  lengthUnits: Set<string>
  clockFields: Set<string>
  manifestFields: Set<string>
  transitionFields: Set<string>
  stateFields: Set<string>
  holdKindFields: Set<string>
  linkKindFields: Set<string>
  eventFields: Set<string>
  stepParams: Set<string>
}

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function present(value: unknown): boolean {
  if (value === undefined || value === null) return false
  return !(Array.isArray(value) && value.length === 0)
}

function addKeys(into: Set<string>, row: unknown, names: readonly string[]): void {
  if (!isObject(row)) return
  for (const name of names) if (present(row[name])) into.add(name)
}

function walk(value: unknown, visit: (node: Json) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit)
    return
  }
  if (!isObject(value)) return
  visit(value)
  for (const child of Object.values(value)) walk(child, visit)
}

const BODY_VOTE_ADDED = [
  'noMajority',
  'excludeSeats',
  'extraterritorialVotes',
  'outcomeRules',
  'conditionsFrom',
  'outcomeFrom',
] as const

function addStepParams(into: Set<string>, action: Json): void {
  if (action.type === 'body_vote') {
    for (const name of BODY_VOTE_ADDED) if (present(action[name])) into.add(`body_vote.${name}`)
    const thresholds = action.thresholds
    if (Array.isArray(thresholds) && thresholds.some((t) => isObject(t) && present(t.votes))) {
      into.add('body_vote.thresholds.votes')
    }
  }
  if (action.type === 'elect_version') {
    const recompute = action.recompute
    if (Array.isArray(recompute) && recompute.includes('clock_lengths')) {
      into.add('elect_version.recompute.clock_lengths')
    }
  }
}

const ROUTE_FIELDS = ['body', 'parentLifecycles', 'findingKinds', 'windowStartsFrom'] as const

function addRouteFields(into: Set<string>, route: unknown): void {
  if (!isObject(route)) return
  for (const name of ROUTE_FIELDS) if (present(route[name])) into.add(`appealRoute.${name}`)
  if (isObject(route.when) && present(route.when.decisionClass)) {
    into.add('appealRoute.when.decisionClass')
  }
}

export const STEP_PARAMS_ADDED = [
  ...ROUTE_FIELDS.map((name) => `appealRoute.${name}`),
  'appealRoute.when.decisionClass',
  ...BODY_VOTE_ADDED.map((name) => `body_vote.${name}`),
  'body_vote.thresholds.votes',
  'elect_version.recompute.clock_lengths',
]

function emptyUse(): VocabularyUse {
  return {
    stepTypes: new Set(),
    effects: new Set(),
    facts: new Set(),
    lengthUnits: new Set(),
    clockFields: new Set(),
    manifestFields: new Set(),
    transitionFields: new Set(),
    stateFields: new Set(),
    holdKindFields: new Set(),
    linkKindFields: new Set(),
    eventFields: new Set(),
    stepParams: new Set(),
  }
}

const FIELD_NAMES = {
  manifest: Object.keys(VOCABULARY_MANIFEST_FIELDS),
  transition: Object.keys(VOCABULARY_TRANSITION_FIELDS),
  state: Object.keys(VOCABULARY_STATE_FIELDS),
  clock: Object.keys(VOCABULARY_CLOCK_RULE_FIELDS),
  event: Object.keys(VOCABULARY_EVENT_FIELDS),
  holdKind: Object.keys(VOCABULARY_HOLD_KIND_FIELDS),
  linkKind: Object.keys(VOCABULARY_LINK_KIND_FIELDS),
}

function useLifecycles(use: VocabularyUse, pack: StatePack): void {
  for (const lifecycle of pack.manifest.lifecycles ?? []) {
    for (const state of lifecycle.states) addKeys(use.stateFields, state, FIELD_NAMES.state)
    for (const transition of lifecycle.transitions) {
      addKeys(use.transitionFields, transition, FIELD_NAMES.transition)
      use.stepTypes.add(transition.action.type)
      addStepParams(use.stepParams, transition.action)
    }
  }
}

function useKinds(use: VocabularyUse, pack: StatePack): void {
  for (const rule of pack.manifest.rules) addKeys(use.clockFields, rule, FIELD_NAMES.clock)
  for (const event of pack.manifest.events ?? []) addKeys(use.eventFields, event, FIELD_NAMES.event)
  for (const kind of pack.manifest.holdKinds ?? []) {
    addKeys(use.holdKindFields, kind, FIELD_NAMES.holdKind)
  }
  for (const kind of pack.manifest.linkKinds ?? []) {
    addKeys(use.linkKindFields, kind, FIELD_NAMES.linkKind)
  }
  for (const route of pack.appealRoutes) addRouteFields(use.stepParams, route)
}

function useNodes(use: VocabularyUse, manifest: Json): void {
  const steps: readonly string[] = STEP_TYPE_KEYS
  const effects: readonly string[] = EFFECT_KEYS
  walk(manifest, (node) => {
    if (typeof node.fact === 'string') use.facts.add(node.fact)
    if (typeof node.unit === 'string') use.lengthUnits.add(node.unit)
    if (typeof node.type !== 'string') return
    if (effects.includes(node.type)) use.effects.add(node.type)
    if (steps.includes(node.type)) use.stepTypes.add(node.type)
  })
}

export function vocabularyUse(packs: readonly StatePack[]): VocabularyUse {
  const use = emptyUse()
  for (const pack of packs) {
    const manifest = pack.manifest as unknown as Json
    addKeys(use.manifestFields, manifest, FIELD_NAMES.manifest)
    useLifecycles(use, pack)
    useKinds(use, pack)
    useNodes(use, manifest)
  }
  return use
}
