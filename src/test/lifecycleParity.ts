import type {
  Lifecycle,
  LifecycleTransition,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { mappedStates } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export type Edge = readonly [string, string]

const CORE_SHAPED_CATEGORY: Readonly<Record<string, StateCategory>> = {
  submitted: 'intake',
  under_review: 'open',
  decided: 'decided',
  issued: 'active',
  suspended: 'active',
  closed: 'closed_approved',
  denied: 'closed_denied',
  withdrawn: 'closed_other',
  expired: 'closed_other',
}

const isCoreShaped = (key: string): boolean => Object.hasOwn(CORE_SHAPED_CATEGORY, key)

export const RECORDED_EDGES_WITHOUT_DIRECT_ISSUE: readonly Edge[] = [
  ['decided', 'expired'],
  ['decided', 'issued'],
  ['decided', 'withdrawn'],
  ['issued', 'closed'],
  ['issued', 'expired'],
  ['issued', 'suspended'],
  ['submitted', 'denied'],
  ['submitted', 'under_review'],
  ['submitted', 'withdrawn'],
  ['suspended', 'closed'],
  ['suspended', 'issued'],
  ['under_review', 'decided'],
  ['under_review', 'denied'],
  ['under_review', 'withdrawn'],
]

export const RECORDED_EDGES_WITH_DIRECT_ISSUE: readonly Edge[] = [
  ...RECORDED_EDGES_WITHOUT_DIRECT_ISSUE,
  ['submitted', 'issued'],
]

export function recordedEdges(
  directIssue: boolean,
  options: { suspension: boolean } = { suspension: true },
): readonly Edge[] {
  const edges = directIssue ? RECORDED_EDGES_WITH_DIRECT_ISSUE : RECORDED_EDGES_WITHOUT_DIRECT_ISSUE
  return options.suspension ? edges : edges.filter((edge) => !edge.includes('suspended'))
}

function targetsOf(to: LifecycleTransition['to']): string[] {
  return mappedStates(to)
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
            .filter((to) => isCoreShaped(from) && isCoreShaped(to))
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
        fromsOf(t.from).flatMap((from) => targetsOf(t.to).map((to): Edge => [from, to])),
      ),
  )
}

export function lifecycleOfType(pack: StatePack, classification: ProceedingClassification) {
  return (pack.manifest.lifecycles ?? []).find((l) => l.key === classification.lifecycleKey)
}

export function coreNamedMismatches(pack: StatePack): string[] {
  const applications = (pack.manifest.lifecycles ?? []).filter((l) => l.caseKind === 'application')
  return applications.flatMap((l) =>
    l.states
      .filter((s) => isCoreShaped(s.key) && CORE_SHAPED_CATEGORY[s.key] !== s.category)
      .map((s) => `${l.key}.${s.key}`),
  )
}
