import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { mappedStates } from '@/features/packs/schema/lifecycle'

export const CASE_EDGES_TODAY: Readonly<Record<string, readonly string[]>> = {
  intake: ['investigating'],
  investigating: ['no_violation', 'violation_found'],
  violation_found: ['in_court', 'no_violation', 'order_issued', 'resolved'],
  no_violation: ['closed'],
  order_issued: ['in_court', 'resolved'],
  in_court: ['resolved'],
  resolved: ['closed'],
  closed: [],
}

export const CASE_LABELS_TODAY: Readonly<Record<string, string>> = {
  intake: 'Received',
  investigating: 'Under investigation',
  violation_found: 'Violation found',
  no_violation: 'No violation found',
  order_issued: 'Order issued',
  in_court: 'In court',
  resolved: 'Resolved',
  closed: 'Closed',
}

const ADDED_MOVES = new Set([
  'return_to_investigation',
  'reopen',
  'close_shell',
  'close_not_pursued',
])

export function enforcementLifecycleOf(pack: StatePack): Lifecycle {
  const found = (pack.manifest.lifecycles ?? []).find((l) => l.caseKind === 'enforcement_case')
  if (found === undefined)
    throw new AppError(ErrorIds.DB_INVARIANT, 'no enforcement case lifecycle')
  return found
}

function pairsOf(t: Lifecycle['transitions'][number]): [string, string][] {
  if (ADDED_MOVES.has(t.key) || t.to === undefined) return []
  const targets = mappedStates(t.to)
  const sources = Array.isArray(t.from) ? t.from : [t.from]
  return sources.flatMap((from) =>
    targets.filter((to) => to !== from).map((to): [string, string] => [from, to]),
  )
}

export function caseEdgesOf(lifecycle: Lifecycle): Record<string, string[]> {
  const pairs = lifecycle.transitions.flatMap(pairsOf)
  return Object.fromEntries(
    lifecycle.states.map((s) => [
      s.key,
      [...new Set(pairs.filter(([from]) => from === s.key).map(([, to]) => to))].sort(),
    ]),
  )
}

export function edgesWithoutOrders(): Record<string, readonly string[]> {
  return Object.fromEntries(
    Object.entries(CASE_EDGES_TODAY)
      .filter(([state]) => state !== 'order_issued')
      .map(([state, to]) => [state, to.filter((s) => s !== 'order_issued')]),
  )
}

export function labelsOf(lifecycle: Lifecycle): Record<string, string> {
  return Object.fromEntries(lifecycle.states.map((s) => [s.key, s.label]))
}

export function labelsWithoutOrders(): Record<string, string> {
  return Object.fromEntries(Object.entries(CASE_LABELS_TODAY).filter(([k]) => k !== 'order_issued'))
}

export function manifestIssues(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}
