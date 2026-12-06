import {
  CORE_STATE_CATEGORY,
  CORE_TRANSITIONS,
  type CoreState,
  isCoreState,
  isTransitionAllowed,
} from '@/features/applications/states'
import type { Lifecycle, ProceedingClassification, StatePack } from '@/features/packs/schema'

export type Edge = readonly [string, string]

export interface TypeShape {
  allowsDirectIssue: boolean
  closesOn?: string
}

function targetsOf(to: string | Record<string, string> | undefined): string[] {
  if (to === undefined) return []
  return typeof to === 'string' ? [to] : Object.values(to)
}

function fromsOf(from: string | string[]): string[] {
  return [from].flat()
}

function distinct(edges: Edge[]): Edge[] {
  const seen = new Map<string, Edge>()
  for (const edge of edges) seen.set(edge.join('>'), edge)
  return [...seen.values()]
}

export function sortEdges(edges: readonly Edge[]): Edge[] {
  return [...edges].sort((a, b) => a.join('>').localeCompare(b.join('>')))
}

export function lifecycleEdges(lifecycle: Lifecycle, switches: Record<string, boolean>): Edge[] {
  return distinct(
    lifecycle.transitions
      .filter((t) => t.requiresSwitch === undefined || switches[t.requiresSwitch] === true)
      .filter((t) => t.operationOfLaw === undefined)
      .flatMap((t) =>
        fromsOf(t.from).flatMap((from) =>
          targetsOf(t.to)
            .filter((to) => isCoreState(from) && isCoreState(to))
            .map((to): Edge => [from, to]),
        ),
      ),
  )
}

export function byLawEdges(lifecycle: Lifecycle): Edge[] {
  return distinct(
    lifecycle.transitions
      .filter((t) => t.operationOfLaw !== undefined)
      .flatMap((t) =>
        fromsOf(t.from).flatMap((from) =>
          targetsOf(t.to)
            .filter((to) => !isCoreState(from) || !isCoreState(to))
            .map((to): Edge => [from, to]),
        ),
      ),
  )
}

export function coreEdges(workflow: TypeShape): Edge[] {
  return (Object.keys(CORE_TRANSITIONS) as CoreState[])
    .filter((from) => from !== 'draft')
    .flatMap((from) =>
      CORE_TRANSITIONS[from]
        .filter((to) => isTransitionAllowed(from, to, workflow))
        .map((to): Edge => [from, to]),
    )
}

export function lifecycleOfType(pack: StatePack, classification: ProceedingClassification) {
  return (pack.manifest.lifecycles ?? []).find((l) => l.key === classification.lifecycleKey)
}

export function coreNamedMismatches(pack: StatePack): string[] {
  return (pack.manifest.lifecycles ?? []).flatMap((l) =>
    l.states
      .filter((s) => isCoreState(s.key) && CORE_STATE_CATEGORY[s.key] !== s.category)
      .map((s) => `${l.key}.${s.key}`),
  )
}
