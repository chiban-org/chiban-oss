import { ENGINE_EVENT_ALIASES } from '@/features/lifecycle/events/engineEvents'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'
import type { DerivedEvent, DerivedTerm } from '@/features/packs/schema/vocabulary/clockEvents'
import { declaredEventKeys } from './restartRule'

interface Declared {
  key: string
  derived: DerivedEvent
}

export function derivedDeclarations(m: Pick<PackManifestData, 'events'>): Declared[] {
  return (m.events ?? []).flatMap((e) =>
    e.derived === undefined ? [] : [{ key: e.key, derived: e.derived }],
  )
}

export function derivedTerms(derived: DerivedEvent): readonly DerivedTerm[] {
  return 'earliestOf' in derived ? derived.earliestOf : derived.latestOf
}

export function termEvent(term: DerivedTerm): string {
  return 'event' in term ? term.event : term.nextRegularMeeting.after
}

export function derivedEventKeys(m: PackManifestData): string[] {
  return derivedDeclarations(m).map((d) => d.key)
}

export function derivedTermEvents(m: PackManifestData): string[] {
  return derivedDeclarations(m).flatMap((d) => derivedTerms(d.derived).map(termEvent))
}

function transitionEmits(t: LifecycleTransition): string[] {
  const onParent = (t.effects ?? []).flatMap((e) =>
    e.type === 'emit_on_parent' && typeof e.event === 'string' ? [e.event] : [],
  )
  return [...(t.emits ?? []), ...Object.values(t.outcomeEmits ?? {}).flat(), ...onParent]
}

function dependsOnItself(start: string, edges: ReadonlyMap<string, readonly string[]>): boolean {
  const seen = new Set<string>()
  const queue = [...(edges.get(start) ?? [])]
  while (queue.length > 0) {
    const next = queue.shift() as string
    if (next === start) return true
    if (seen.has(next)) continue
    seen.add(next)
    queue.push(...(edges.get(next) ?? []))
  }
  return false
}

function knownEvents(m: PackManifestData): ReadonlySet<string> {
  const reservedAliases = Object.values(ENGINE_EVENT_ALIASES).flatMap((a) => Object.keys(a))
  return new Set([...declaredEventKeys(m), ...reservedAliases])
}

export function unknownPackEvent(m: PackManifestData, key: string): boolean {
  return !knownEvents(m).has(key) && key.startsWith(`${m.id}.`)
}

function termIssues(m: PackManifestData, d: Declared): string[] {
  const boards = new Set(m.boardTypes.map((b) => b.key))
  return derivedTerms(d.derived).flatMap((term) => {
    const event = termEvent(term)
    const issues = !unknownPackEvent(m, event)
      ? []
      : [`Derived event ${d.key} waits for event ${event}, which the pack does not declare.`]
    if ('nextRegularMeeting' in term && !boards.has(term.nextRegularMeeting.boardKind)) {
      const kind = term.nextRegularMeeting.boardKind
      issues.push(
        `Derived event ${d.key} waits for a meeting of ${kind}, which is not a declared board type.`,
      )
    }
    return issues
  })
}

export function derivedIssues(m: PackManifestData): string[] {
  const declared = derivedDeclarations(m)
  const keys = new Set(declared.map((d) => d.key))
  const emitted = new Set(
    (m.lifecycles ?? []).flatMap((l) => l.transitions.flatMap(transitionEmits)),
  )
  const edges = new Map(
    declared.map((d) => [
      d.key,
      derivedTerms(d.derived)
        .map(termEvent)
        .filter((e) => keys.has(e)),
    ]),
  )
  return declared.flatMap((d) => [
    ...(emitted.has(d.key) ? [`Derived event ${d.key} is also emitted by a transition.`] : []),
    ...(dependsOnItself(d.key, edges) ? [`Derived event ${d.key} depends on itself.`] : []),
    ...termIssues(m, d),
  ])
}
