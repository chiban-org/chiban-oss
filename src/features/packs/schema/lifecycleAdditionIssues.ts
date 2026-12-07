import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { STEP_PAYLOAD_KEYS } from '@/features/lifecycle/steps/payloads'
import { clockRulesOf } from './conditionReferences'
import { latestClockRules } from './latestClockRules'
import type { Lifecycle, LifecycleTransition } from './lifecycle'
import { acceptedEventIssues } from './lifecycleAnchorIssues'
import { fromOf, targetsOf } from './lifecycleGraphIssues'
import type { PackManifestData } from './manifest'

function at(l: Lifecycle, t: LifecycleTransition): string {
  return `lifecycle ${l.key}@${l.version}: transition ${t.key}`
}

function lateEntryIssues(l: Lifecycle): string[] {
  const enteredByLaw = new Set(
    l.transitions.filter((t) => t.operationOfLaw !== undefined).flatMap(targetsOf),
  )
  return l.transitions
    .filter((t) => t.lateEntry === true && !fromOf(t).every((s) => enteredByLaw.has(s)))
    .map(
      (t) => `${at(l, t)} lateEntry needs a from state entered by an operation-of-law transition`,
    )
}

function selectTextIssues(l: Lifecycle): string[] {
  return l.transitions.flatMap((t) =>
    (t.operationOfLaw?.select ?? [])
      .filter((s) => s.text !== undefined && s.outcome !== null)
      .map(() => `${at(l, t)} select text needs outcome null`),
  )
}

function extraFieldIssues(l: Lifecycle): string[] {
  const base = new Set(STEP_PAYLOAD_KEYS.body_vote)
  return l.transitions.flatMap((t) => {
    const fields = t.action.type === 'body_vote' ? t.action.extraFields : undefined
    if (!Array.isArray(fields)) return []
    return fields
      .map((f) => (typeof f === 'object' && f !== null ? String((f as { key?: unknown }).key) : ''))
      .filter((key) => base.has(key))
      .map((key) => `${at(l, t)} extraFields key ${key} collides with a payload key`)
  })
}

function lifecycleOutcomeIssues(m: PackManifestData): string[] {
  const rules = new Map(latestClockRules(clockRulesOf(m)).map((r) => [r.key, r]))
  const lifecycles = m.lifecycles ?? []
  const naming = (clock: string) =>
    lifecycles.map((l) => l.transitions.filter((t) => t.operationOfLaw?.clock === clock).length)
  const orphans = [...rules.values()]
    .filter((r) => r.consequence.kind === 'lifecycle_outcome')
    .filter((r) => {
      const counts = naming(r.key)
      return counts.every((n) => n === 0) || counts.some((n) => n > 1)
    })
    .map(
      (r) =>
        `clock ${r.key}: lifecycle_outcome needs exactly one operationOfLaw transition naming it`,
    )
  const wrongKind = lifecycles.flatMap((l) =>
    l.transitions.flatMap((t) => {
      const spec = t.operationOfLaw
      const rule = spec === undefined ? undefined : rules.get(spec.clock)
      return spec !== undefined &&
        rule !== undefined &&
        rule.consequence.kind !== 'lifecycle_outcome'
        ? [`${at(l, t)} operationOfLaw clock ${spec.clock} needs consequence lifecycle_outcome`]
        : []
    }),
  )
  return [...orphans, ...wrongKind]
}

function holdKindIssues(m: PackManifestData): string[] {
  const clocks = new Set(clockRulesOf(m).map((r) => r.key))
  const moves = new Set((m.lifecycles ?? []).flatMap((l) => l.transitions.map((t) => t.key)))
  return (m.holdKinds ?? []).flatMap((k) => [
    ...(k.pausesClocks ?? [])
      .filter((c) => !clocks.has(c))
      .map((c) => `holdKind ${k.key}: pausesClocks names ${c}, which is not a clock rule`),
    ...(k.blocksMoves ?? [])
      .filter((t) => !moves.has(t))
      .map((t) => `holdKind ${k.key}: blocksMoves names ${t}, which no lifecycle declares`),
  ])
}

function linkKindIssues(m: PackManifestData): string[] {
  const kinds = new Set<string>(CASE_KINDS)
  return (m.linkKinds ?? []).flatMap((k) =>
    (['from', 'to'] as const)
      .filter((side) => !kinds.has(k[side]))
      .map((side) => `linkKind ${k.key}: ${side} is not a case kind`),
  )
}

function lifecycleKeysOf(c: PackManifestData['classifications'][number]): string[] {
  const chosen =
    c.lifecycleBy === undefined
      ? []
      : [...Object.values(c.lifecycleBy.lifecycles), c.lifecycleBy.default]
  return [...(c.lifecycleKey === undefined ? [] : [c.lifecycleKey]), ...chosen]
}

function substepIssues(m: PackManifestData): string[] {
  const lifecycles = m.lifecycles ?? []
  return m.classifications.flatMap((c) => {
    const keys = lifecycleKeysOf(c)
    const owned = lifecycles.filter((l) => keys.includes(l.key))
    const own = new Set(owned.flatMap((l) => l.states.map((s) => s.key)))
    return c.requiredSubsteps
      .filter((s) => !own.has(s.state))
      .map(
        (s) =>
          `classification ${c.key}: substep ${s.key} names state ${s.state}, which is not a state of lifecycle ${keys.join(' or ')}`,
      )
  })
}

export function lifecycleAdditionIssues(m: PackManifestData): string[] {
  return [
    ...(m.lifecycles ?? []).flatMap((l) => [
      ...lateEntryIssues(l),
      ...selectTextIssues(l),
      ...extraFieldIssues(l),
    ]),
    ...acceptedEventIssues(m),
    ...lifecycleOutcomeIssues(m),
    ...holdKindIssues(m),
    ...linkKindIssues(m),
    ...substepIssues(m),
  ]
}
