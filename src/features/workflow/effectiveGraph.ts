import {
  bypassesOnlyStatesThatAreOn,
  entersOnlySwitchedOffStates,
  statesSwitchedOff,
  targetsOf,
} from '@/features/lifecycle/optionalStates'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { switchesRuleOut } from '@/features/workflow/lifecycleSwitches'
import type { WorkflowIssue } from '@/features/workflow/validateWorkflow'

export interface GraphSettings {
  switches?: Readonly<Record<string, boolean>> | undefined
  optionalStates?: Readonly<Record<string, boolean>> | undefined
}

export interface EffectiveGraph {
  states: string[]
  transitions: LifecycleTransition[]
}

function fromOf(t: LifecycleTransition): string[] {
  return [t.from].flat()
}

function switchedOn(
  t: LifecycleTransition,
  settings: GraphSettings,
  defaults: Readonly<Record<string, boolean>>,
): boolean {
  const switches = { ...defaults, ...settings.switches }
  if (switchesRuleOut(t.when, switches)) return false
  return t.requiresSwitch === undefined || switches[t.requiresSwitch] === true
}

export function effectiveGraph(
  lifecycle: Lifecycle,
  settings: GraphSettings,
  switchDefaults: Readonly<Record<string, boolean>> = {},
): EffectiveGraph {
  const off = statesSwitchedOff(lifecycle, settings.optionalStates)
  return {
    states: lifecycle.states.map((s) => s.key).filter((key) => !off.includes(key)),
    transitions: lifecycle.transitions.filter(
      (t) =>
        switchedOn(t, settings, switchDefaults) &&
        !entersOnlySwitchedOffStates(lifecycle, t, off) &&
        !bypassesOnlyStatesThatAreOn(lifecycle, t, off) &&
        !fromOf(t).every((s) => off.includes(s)),
    ),
  }
}

function switchOffIssues(
  lifecycle: Lifecycle,
  settings: GraphSettings,
  switchDefaults: Readonly<Record<string, boolean>>,
): WorkflowIssue[] {
  const requested = Object.entries(settings.optionalStates ?? {})
    .filter(([, on]) => !on)
    .map(([key]) => key)
  const graph = effectiveGraph(lifecycle, settings, switchDefaults)
  return lifecycle.states.flatMap((s): WorkflowIssue[] => {
    if (!requested.includes(s.key)) return []
    if (s.optional === undefined) return [{ code: 'state_not_optional', state: s.key }]
    const bypass = s.optional.bypass
    return graph.transitions.some((t) => t.key === bypass)
      ? []
      : [{ code: 'optional_state_without_bypass', state: s.key }]
  })
}

function reachableFrom(start: string[], edges: [string, string][]): Set<string> {
  const seen = new Set(start)
  const queue = [...start]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const [from, to] of edges) {
      if (from === next && !seen.has(to)) {
        seen.add(to)
        queue.push(to)
      }
    }
  }
  return seen
}

export function effectiveGraphIssues(
  lifecycle: Lifecycle,
  settings: GraphSettings,
  switchDefaults: Readonly<Record<string, boolean>> = {},
): WorkflowIssue[] {
  const refused = switchOffIssues(lifecycle, settings, switchDefaults)
  if (refused.length > 0) return refused
  const graph = effectiveGraph(lifecycle, settings, switchDefaults)
  const edges = graph.transitions.flatMap((t) =>
    fromOf(t).flatMap((from) =>
      targetsOf(t)
        .filter((to) => graph.states.includes(to))
        .map((to): [string, string] => [from, to]),
    ),
  )
  const reachable = reachableFrom([lifecycle.initial], edges)
  const finals = lifecycle.states
    .filter((s) => graph.states.includes(s.key))
    .filter(
      (s) => s.terminal === true || (TERMINAL_CATEGORIES as readonly string[]).includes(s.category),
    )
    .map((s) => s.key)
  const leadingOut = reachableFrom(
    finals,
    edges.map(([from, to]): [string, string] => [to, from]),
  )
  return [
    ...graph.states
      .filter((key) => !reachable.has(key))
      .map((state): WorkflowIssue => ({ code: 'unreachable_state', state })),
    ...graph.states
      .filter((key) => reachable.has(key) && !leadingOut.has(key))
      .map((state): WorkflowIssue => ({ code: 'no_way_out', state })),
  ]
}
