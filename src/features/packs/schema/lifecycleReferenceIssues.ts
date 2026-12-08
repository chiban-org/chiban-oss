import { ENGINE_EVENTS, engineEventOwner } from '@/features/lifecycle/events/engineEvents'
import { SYSTEM_RECORDED_PURPOSES } from '@/features/lifecycle/purposes'
import { clockRulesOf, conditionIssues, emittedEvents, usedEvents } from './conditionReferences'
import { type OnlyWhen, OnlyWhenSchema } from './factConditions'
import {
  type Lifecycle,
  type LifecycleTransition,
  RESERVED_ACTORS,
  RESERVED_EVENTS,
} from './lifecycle'
import { declaredFactIssues } from './lifecycleFactIssues'
import { targetsOf } from './lifecycleGraphIssues'
import type { PackManifestData } from './manifest'
import { isLegacyEngineEvent } from './startEvents'

function declaredActors(m: PackManifestData): ReadonlySet<string> {
  return new Set<string>([
    ...RESERVED_ACTORS,
    ...m.boardTypes.map((b) => b.key),
    ...(m.lifecycleRoles ?? []).map((r) => r.key),
    ...(m.authoritySlots ?? []).map((s) => s.key),
  ])
}

function actorIssues(l: Lifecycle, at: string, actors: ReadonlySet<string>): string[] {
  const authority = l.states.flatMap((s) =>
    s.authority !== undefined && !actors.has(s.authority)
      ? [`${at} state ${s.key} names undeclared authority ${s.authority}`]
      : [],
  )
  const named = l.transitions.flatMap((t) =>
    t.actors
      .filter((a) => !actors.has(a))
      .map((a) => `${at} transition ${t.key} names undeclared actor ${a}`),
  )
  const byLaw = l.transitions.flatMap((t) => {
    const onlyLaw = t.actors.length === 1 && t.actors[0] === 'operation_of_law'
    if (t.operationOfLaw !== undefined && !onlyLaw) {
      return [
        `${at} transition ${t.key} fires by operation of law and its actors must be exactly operation_of_law`,
      ]
    }
    const engineRecorded = t.purpose !== undefined && SYSTEM_RECORDED_PURPOSES.includes(t.purpose)
    if (
      t.operationOfLaw === undefined &&
      !engineRecorded &&
      t.actors.includes('operation_of_law')
    ) {
      return [`${at} transition ${t.key} names operation_of_law without operationOfLaw`]
    }
    return []
  })
  return [...authority, ...named, ...byLaw]
}

function engineEventIssue(l: Lifecycle, t: LifecycleTransition, at: string, key: string) {
  if (ENGINE_EVENTS[l.caseKind].includes(key)) return []
  const owner = engineEventOwner(key)
  if (owner !== null) return [`${at} transition ${t.key}: ${key} is an engine event of ${owner}`]
  if (isLegacyEngineEvent(key)) return []
  return [`${at} transition ${t.key} emits undeclared event ${key}`]
}

function emitIssues(
  l: Lifecycle,
  t: LifecycleTransition,
  at: string,
  declared: ReadonlySet<string>,
): string[] {
  const keys = [...(t.emits ?? []), ...Object.values(t.outcomeEmits ?? {}).flat()]
  return keys.flatMap((key) => {
    if ((RESERVED_EVENTS as readonly string[]).includes(key)) {
      return [`${at} transition ${t.key} emits reserved event ${key}`]
    }
    return declared.has(key) ? [] : engineEventIssue(l, t, at, key)
  })
}

const CITED_CATEGORIES: ReadonlySet<string> = new Set(['decided', 'closed_denied'])

function hasLegalEffect(l: Lifecycle, t: LifecycleTransition): boolean {
  const cited = new Set(l.states.filter((s) => CITED_CATEGORIES.has(s.category)).map((s) => s.key))
  return (
    t.reopens === true ||
    t.operationOfLaw !== undefined ||
    targetsOf(t).some((state) => cited.has(state))
  )
}

const TOWN_RULE_LABEL = 'Town rule'

function citationIssues(where: string, l: Lifecycle, t: LifecycleTransition): string[] {
  if (!hasLegalEffect(l, t)) return []
  if (t.citation === undefined) return [`${where} has legal effect and needs a citation`]
  if (t.citation.url !== null) return []
  if (t.reopens === true || t.operationOfLaw !== undefined) {
    return [`${where} fires by law or reopens and needs a citation with a url`]
  }
  return t.citation.label === TOWN_RULE_LABEL
    ? []
    : [`${where} cites ${t.citation.label} without a url; only the town rule may omit one`]
}

function effectConditions(t: LifecycleTransition): OnlyWhen[] {
  return (t.effects ?? []).flatMap((e) => {
    const parsed = OnlyWhenSchema.safeParse(e.appliesWhen)
    return parsed.success ? [parsed.data] : []
  })
}

function transitionIssues(l: Lifecycle, at: string, m: PackManifestData): string[] {
  const switches = new Set((m.switches ?? []).map((s) => s.key))
  const declaredEvents = new Set((m.events ?? []).map((e) => e.key))
  return l.transitions.flatMap((t) => {
    const where = `${at} transition ${t.key}`
    const conditions = [
      t.when,
      t.operationOfLaw?.precondition,
      ...(t.operationOfLaw?.select ?? []).map((s) => s.when),
      ...effectConditions(t),
    ]
    return [
      ...(t.requiresSwitch !== undefined && !switches.has(t.requiresSwitch)
        ? [`${where} requires undeclared switch ${t.requiresSwitch}`]
        : []),
      ...emitIssues(l, t, at, declaredEvents),
      ...conditions.flatMap((c) => [
        ...conditionIssues(where, c, m),
        ...declaredFactIssues(where, c, m),
      ]),
      ...citationIssues(where, l, t),
    ]
  })
}

function duplicateKeys(keys: readonly string[]): string[] {
  return keys.filter((key, index) => keys.indexOf(key) !== index)
}

function declarationIssues(m: PackManifestData): string[] {
  const prefix = `${m.id}.`
  const emitted = emittedEvents(m)
  const used = usedEvents(m)
  const collisions = new Set<string>([...RESERVED_ACTORS, ...m.boardTypes.map((b) => b.key)])
  const events = m.events ?? []
  return [
    ...duplicateKeys(events.map((e) => e.key)).map((k) => `duplicate event ${k}`),
    ...duplicateKeys((m.switches ?? []).map((s) => s.key)).map((k) => `duplicate switch ${k}`),
    ...duplicateKeys((m.lifecycleRoles ?? []).map((r) => r.key)).map(
      (k) => `duplicate lifecycle role ${k}`,
    ),
    ...events.flatMap((e) => [
      ...(e.key.startsWith(prefix) ? [] : [`event ${e.key} must carry the pack prefix ${prefix}`]),
      ...(emitted.has(e.key) ? [] : [`event ${e.key} is emitted by no transition`]),
      ...(emitted.has(e.key) && !used.has(e.key) ? [`event ${e.key} is used by nothing`] : []),
    ]),
    ...(m.switches ?? [])
      .filter((s) => !s.key.startsWith(prefix))
      .map((s) => `switch ${s.key} must carry the pack prefix ${prefix}`),
    ...(m.lifecycleRoles ?? [])
      .filter((r) => collisions.has(r.key))
      .map((r) => `lifecycle role ${r.key} collides with a board type or reserved actor`),
  ]
}

function usedClocks(l: Lifecycle): string[] {
  const keys = l.transitions.flatMap((t) => [
    ...(t.operationOfLaw === undefined ? [] : [t.operationOfLaw.clock]),
    ...(t.effects ?? []).flatMap((e) =>
      (e.type === 'adjust_clock' || e.type === 'start_follow_up') && typeof e.clock === 'string'
        ? [e.clock]
        : [],
    ),
  ])
  return [...new Set(keys)]
}

function classificationIssues(m: PackManifestData): string[] {
  const lifecycles = m.lifecycles ?? []
  const clockKeys = new Set(clockRulesOf(m).map((r) => r.key))
  return m.classifications.flatMap((c) => {
    if (c.lifecycleKey === undefined) return []
    const named = lifecycles.filter((l) => l.key === c.lifecycleKey)
    if (named.length === 0) {
      return [`classification ${c.key} names undeclared lifecycle ${c.lifecycleKey}`]
    }
    return named.flatMap((l) => [
      ...(l.caseKind === 'application'
        ? []
        : [
            `classification ${c.key} names lifecycle ${l.key}, which is not an application lifecycle`,
          ]),
      ...usedClocks(l)
        .filter((clock) => clockKeys.has(clock) && !c.mandatoryRuleKeys.includes(clock))
        .map(
          (clock) =>
            `lifecycle ${l.key}@${l.version} uses clock ${clock}, which classification ${c.key} does not bind`,
        ),
    ])
  })
}

function disclosureConditionIssues(m: PackManifestData): string[] {
  return (m.disclosure ?? []).flatMap((d) => {
    const where = `disclosure ${d.caseKind}`
    return [
      ...conditionIssues(where, d.disclosable, m),
      ...declaredFactIssues(where, d.disclosable, m),
    ]
  })
}

export function lifecycleReferenceIssues(m: PackManifestData): string[] {
  const actors = declaredActors(m)
  return [
    ...declarationIssues(m),
    ...(m.lifecycles ?? []).flatMap((l) => {
      const at = `lifecycle ${l.key}@${l.version}:`
      return [...actorIssues(l, at, actors), ...transitionIssues(l, at, m)]
    }),
    ...classificationIssues(m),
    ...disclosureConditionIssues(m),
  ]
}
