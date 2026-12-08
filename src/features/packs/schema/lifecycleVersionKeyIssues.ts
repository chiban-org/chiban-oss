import { flattenConditions, type OnlyWhen } from './factConditions'
import type { Lifecycle, LifecycleTransition } from './lifecycle'
import type { PackManifestData } from './manifest'
import { vocabularyTransitionKeyRefs } from './vocabulary'

interface KeyReference {
  key: string
  site: string
}

function conditionsOf(t: LifecycleTransition): OnlyWhen[] {
  return [
    ...(t.when === undefined ? [] : [t.when]),
    ...(t.operationOfLaw?.precondition === undefined ? [] : [t.operationOfLaw.precondition]),
    ...(t.operationOfLaw?.select ?? []).map((s) => s.when),
  ]
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

function referencesOf(t: LifecycleTransition): KeyReference[] {
  const superseded = (t.effects ?? [])
    .filter((e) => e.type === 'supersede')
    .flatMap((e) => stringsOf(e.transitions))
    .map((key) => ({ key, site: `the supersede effect of ${t.key}` }))
  const overridden = stringsOf(t.action.overrideAgainst).map((key) => ({
    key,
    site: `overrideAgainst of ${t.key}`,
  }))
  const targeted = conditionsOf(t)
    .flatMap((when) => flattenConditions(when))
    .flatMap((c) => (c.fact === 'linked' ? (c.match.targetsTransition ?? []) : []))
    .map((key) => ({ key, site: `a linked condition of ${t.key}` }))
  return [...superseded, ...overridden, ...targeted]
}

function droppedKeyIssues(
  older: Lifecycle,
  newer: Lifecycle,
  m: PackManifestData | undefined,
): string[] {
  const olderKeys = new Set(older.transitions.map((t) => t.key))
  const newerKeys = new Set(newer.transitions.map((t) => t.key))
  const vocabulary = m === undefined ? [] : vocabularyTransitionKeyRefs(older, m)
  const issues = [...older.transitions.flatMap(referencesOf), ...vocabulary]
    .filter((r) => olderKeys.has(r.key) && !newerKeys.has(r.key))
    .map(
      (r) =>
        `lifecycle ${newer.key}@${newer.version}: drops transition ${r.key}, which version ${older.version} names in ${r.site}`,
    )
  return [...new Set(issues)]
}

export function lifecycleVersionKeyIssues(
  lifecycles: readonly Lifecycle[],
  m?: PackManifestData,
): string[] {
  const ordered = [...lifecycles].sort((a, b) => a.version - b.version)
  return ordered.flatMap((newer) =>
    ordered
      .filter((older) => older.key === newer.key && older.version < newer.version)
      .flatMap((older) => droppedKeyIssues(older, newer, m)),
  )
}
