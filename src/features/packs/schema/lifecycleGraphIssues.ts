import type { Lifecycle, LifecycleTransition } from './lifecycle'
import { TERMINAL_CATEGORIES } from './lifecycle'

const TERMINAL_CATEGORY_SET: ReadonlySet<string> = new Set(TERMINAL_CATEGORIES)

export function targetsOf(t: LifecycleTransition): string[] {
  if (t.to === undefined) return []
  return typeof t.to === 'string' ? [t.to] : Object.values(t.to)
}

export function fromOf(t: LifecycleTransition): string[] {
  return typeof t.from === 'string' ? [t.from] : t.from
}

function duplicates(keys: readonly string[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const key of keys) {
    if (seen.has(key)) repeated.add(key)
    seen.add(key)
  }
  return [...repeated]
}

function reachableFrom(l: Lifecycle): Set<string> {
  const reached = new Set<string>([l.initial])
  const queue = [l.initial]
  for (let state = queue.shift(); state !== undefined; state = queue.shift()) {
    for (const t of l.transitions) {
      if (!fromOf(t).includes(state)) continue
      for (const target of targetsOf(t)) {
        if (reached.has(target)) continue
        reached.add(target)
        queue.push(target)
      }
    }
  }
  return reached
}

function identityIssues(l: Lifecycle, at: string): string[] {
  return [
    ...duplicates(l.states.map((s) => s.key)).map((k) => `${at} duplicate state ${k}`),
    ...duplicates(l.transitions.map((t) => t.key)).map((k) => `${at} duplicate transition ${k}`),
    ...(l.caseKind === 'application' && l.states.some((s) => s.key === 'draft')
      ? [`${at} state key draft is reserved for applications before filing`]
      : []),
  ]
}

function initialIssues(l: Lifecycle, at: string): string[] {
  const initial = l.states.find((s) => s.key === l.initial)
  if (initial === undefined) return [`${at} initial state ${l.initial} is not declared`]
  return initial.terminal === true ? [`${at} initial state ${l.initial} is terminal`] : []
}

function undeclaredIssues(l: Lifecycle, at: string): string[] {
  const declared = new Set(l.states.map((s) => s.key))
  return l.transitions.flatMap((t) =>
    [...fromOf(t), ...targetsOf(t)]
      .filter((state) => !declared.has(state))
      .map((state) => `${at} transition ${t.key} names undeclared state ${state}`),
  )
}

function reachabilityIssues(l: Lifecycle, at: string): string[] {
  if (!l.states.some((s) => s.key === l.initial)) return []
  const reached = reachableFrom(l)
  return l.states
    .filter((s) => !reached.has(s.key))
    .map((s) => `${at} state ${s.key} is not reachable from ${l.initial}`)
}

function exitIssues(l: Lifecycle, at: string): string[] {
  return l.states
    .filter((s) => s.terminal !== true)
    .filter(
      (s) =>
        !l.transitions.some(
          (t) => fromOf(t).includes(s.key) && targetsOf(t).some((target) => target !== s.key),
        ),
    )
    .map((s) => `${at} state ${s.key} is not terminal and has no way out`)
}

function terminalIssues(l: Lifecycle, at: string): string[] {
  return l.states.flatMap((s) => {
    const terminalCategory = TERMINAL_CATEGORY_SET.has(s.category)
    if (s.terminal === true && !terminalCategory) {
      return [`${at} terminal state ${s.key} has non-terminal category ${s.category}`]
    }
    if (s.terminal !== true && terminalCategory) {
      return [`${at} state ${s.key} has terminal category ${s.category} and is not marked terminal`]
    }
    return []
  })
}

function enteringActors(l: Lifecycle, state: string): string[][] {
  return l.transitions
    .filter((t) => targetsOf(t).includes(state) && !fromOf(t).includes(state))
    .map((t) => t.actors)
}

function reopenActorsAllowed(
  l: Lifecycle,
  t: LifecycleTransition,
  state: string,
  firedByLink: ReadonlySet<string>,
): boolean {
  if (firedByLink.has(t.key)) return true
  if (t.actors.length === 1 && t.actors[0] === 'operation_of_law') return true
  if ((t.effects ?? []).some((e) => e.type === 'supersede')) return true
  return enteringActors(l, state).some((actors) => t.actors.every((a) => actors.includes(a)))
}

const DECISION_RETIRING_EFFECTS: readonly string[] = ['supersede', 'reverse_fees']

function retiringIssues(t: LifecycleTransition, at: string, leaving: string[]): string[] {
  const retiring = (t.effects ?? []).filter((e) => DECISION_RETIRING_EFFECTS.includes(e.type))
  return retiring.flatMap((e) =>
    leaving.map(
      (s) => `${at} transition ${t.key} runs ${e.type} on terminal state ${s} without reopens`,
    ),
  )
}

function reopenIssues(l: Lifecycle, at: string, firedByLink: ReadonlySet<string>): string[] {
  const terminal = new Set(l.states.filter((s) => s.terminal === true).map((s) => s.key))
  return l.transitions.flatMap((t) => {
    const leaving = fromOf(t).filter((state) => terminal.has(state))
    if (leaving.length === 0) {
      return t.reopens === true
        ? [`${at} transition ${t.key} has reopens but leaves no terminal state`]
        : []
    }
    if (t.reopens !== true) {
      if (t.to === undefined) return retiringIssues(t, at, leaving)
      return leaving.map(
        (s) => `${at} transition ${t.key} leaves terminal state ${s} without reopens`,
      )
    }
    return leaving
      .filter((s) => !reopenActorsAllowed(l, t, s, firedByLink))
      .map(
        (s) =>
          `${at} transition ${t.key} reopens ${s} and its actors are neither operation_of_law nor the body that decided it`,
      )
  })
}

function bypassTakenOnEntry(l: Lifecycle, bypass: LifecycleTransition, skipped: string): boolean {
  const entering = l.transitions
    .filter((t) => targetsOf(t).includes(skipped) && !fromOf(t).includes(skipped))
    .flatMap(fromOf)
  return fromOf(bypass).some((state) => entering.includes(state)) && targetsOf(bypass).length > 0
}

function bypassIssues(l: Lifecycle, at: string): string[] {
  return l.states.flatMap((s) => {
    if (s.optional === undefined) return []
    const bypass = l.transitions.find((t) => t.key === s.optional?.bypass)
    if (bypass === undefined) {
      return [
        `${at} optional state ${s.key} bypass ${s.optional.bypass} is not a declared transition`,
      ]
    }
    if (targetsOf(bypass).includes(s.key)) {
      return [`${at} optional state ${s.key} bypass ${bypass.key} enters the state it skips`]
    }
    return bypassTakenOnEntry(l, bypass, s.key)
      ? []
      : [
          `${at} optional state ${s.key} bypass ${bypass.key} cannot be taken on the way into the state it skips`,
        ]
  })
}

function versionMapIssues(l: Lifecycle, at: string): string[] {
  const declared = new Set(l.states.map((s) => s.key))
  return (l.lifecycleTransitions ?? []).flatMap((map) => [
    ...(map.fromVersion < l.version
      ? []
      : [`${at} lifecycleTransitions from version ${map.fromVersion} is not earlier`]),
    ...Object.entries(map.states)
      .filter(([, to]) => !declared.has(to))
      .map(([from, to]) => `${at} lifecycleTransitions maps ${from} to undeclared state ${to}`),
  ])
}

export function lifecycleGraphIssues(
  lifecycles: readonly Lifecycle[],
  firedByLink: ReadonlySet<string> = new Set(),
): string[] {
  const versions = duplicates(lifecycles.map((l) => `${l.key}@${l.version}`)).map(
    (id) => `duplicate lifecycle ${id}`,
  )
  const perLifecycle = lifecycles.flatMap((l) => {
    const at = `lifecycle ${l.key}@${l.version}:`
    return [
      ...identityIssues(l, at),
      ...initialIssues(l, at),
      ...undeclaredIssues(l, at),
      ...reachabilityIssues(l, at),
      ...exitIssues(l, at),
      ...terminalIssues(l, at),
      ...reopenIssues(l, at, firedByLink),
      ...bypassIssues(l, at),
      ...versionMapIssues(l, at),
    ]
  })
  return [...versions, ...perLifecycle]
}
