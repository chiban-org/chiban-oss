import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { EFFECT_PARAMS, type EffectKey } from '@/features/lifecycle/effects/params'
import { acceptedEvents, clockRulesOf, conditionIssues } from './conditionReferences'
import { gateConditionIssues } from './gateConditionIssues'
import { HOLD_EFFECTS } from './holdKindFields'
import { declaredFactIssues } from './lifecycleFactIssues'
import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'
import { projectCaseIssues } from './projectCaseIssues'
import {
  MODES_ONLY_FOR,
  SETTING_KINDS,
  type SettingKind,
  VESTING_MODES,
  VestingModeSchema,
} from './vesting'

type Manifest = PackManifestData
type LinkKindData = NonNullable<Manifest['linkKinds']>[number]
type VestingKindData = NonNullable<Manifest['vestingKinds']>[number]

function declaredEvents(m: Manifest): ReadonlySet<string> {
  return new Set([...acceptedEvents(m), ...(m.events ?? []).map((e) => e.key)])
}

function clockKeys(m: Manifest): ReadonlySet<string> {
  return new Set(clockRulesOf(m).map((r) => r.key))
}

const CAPTURED_BY_VALUE: SettingKind = 'local_options'

function isSettingKind(key: string): boolean {
  return (SETTING_KINDS as readonly string[]).includes(key)
}

function clockGroupIssues(m: Manifest): string[] {
  const clocks = clockKeys(m)
  return (m.clockGroups ?? []).flatMap((g) =>
    g.rules
      .filter((r) => !clocks.has(r))
      .map((r) => `clockGroup ${g.key}: rule ${r} is not a clock rule`),
  )
}

function holdKindIssues(m: Manifest): string[] {
  const groups = new Set((m.clockGroups ?? []).map((g) => g.key))
  const events = declaredEvents(m)
  const clocks = clockKeys(m)
  const holdEffects: readonly string[] = HOLD_EFFECTS
  return (m.holdKinds ?? []).flatMap((k) => {
    const at = `holdKind ${k.key}:`
    const effects = (side: string, list: readonly { type: EffectKey }[] | undefined) =>
      (list ?? []).flatMap((e) => {
        if (!holdEffects.includes(e.type))
          return [`${at} ${side} effect ${e.type} is not a hold effect`]
        return EFFECT_PARAMS[e.type].safeParse(e).success
          ? []
          : [`${at} ${side} effect ${e.type} params are invalid`]
      })
    return [
      ...(k.pausesClockGroups ?? [])
        .filter((g) => !groups.has(g))
        .map((g) => `${at} pausesClockGroups names ${g}, which is not declared`),
      ...effects('onPlace', k.onPlace),
      ...effects('onRelease', k.onRelease),
      ...(k.releaseOn?.events ?? [])
        .filter((e) => !events.has(e))
        .map((e) => `${at} releaseOn event ${e} is not declared`),
      ...(k.releaseOn?.clockElapses ?? [])
        .filter((c) => !clocks.has(c))
        .map((c) => `${at} releaseOn clock ${c} is not a clock rule`),
      ...conditionIssues(`${at} requires`, k.requires, m),
      ...declaredFactIssues(`${at} requires`, k.requires, m),
    ]
  })
}

const SHAPE_ENDS: ReadonlyMap<string, { from: string; to: string | null }> = new Map([
  ['project', { from: 'project_case', to: null }],
  ['town', { from: 'town_case', to: null }],
  ['heard_as', { from: 'appeal', to: 'application' }],
])

function shapeIssue(k: LinkKindData): string[] {
  const shape = shapeOf(k)
  const ends = SHAPE_ENDS.get(shape)
  if (ends === undefined) return []
  if (k.from === ends.from && (ends.to === null || k.to === ends.to)) return []
  return [
    `linkKind ${k.key}: shape ${shape} needs from ${ends.from} and to ${ends.to ?? 'any case kind'}`,
  ]
}

function linkKindIssues(m: Manifest): string[] {
  return (m.linkKinds ?? []).flatMap((k) => [
    ...shapeIssue(k),
    ...(k.delivers !== undefined && !['project', 'town'].includes(shapeOf(k))
      ? [`linkKind ${k.key}: delivers needs shape project or town`]
      : []),
  ])
}

function lifecycleClockRuleIssues(m: Manifest): string[] {
  const clocks = clockKeys(m)
  return (m.lifecycles ?? []).flatMap((l) => {
    if (l.clockRules === undefined) return []
    const at = `lifecycle ${l.key}@${l.version}:`
    return [
      ...(l.caseKind === 'application'
        ? [`${at} clockRules is for case kinds other than application`]
        : []),
      ...l.clockRules
        .filter((r) => !clocks.has(r))
        .map((r) => `${at} clockRules names ${r}, which is not a clock rule`),
    ]
  })
}

const NOT_STAFF: readonly string[] = ['applicant', 'operation_of_law']

function electionActorIssues(m: Manifest): string[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions
      .filter(
        (t) =>
          t.action.type === 'elect_version' &&
          t.actors.includes('applicant') &&
          t.actors.every((a) => NOT_STAFF.includes(a)),
      )
      .map(
        (t) =>
          `lifecycle ${l.key}@${l.version}: transition ${t.key} is an election the applicant records and must also list a staff actor`,
      ),
  )
}

function areaIssues(m: Manifest): string[] {
  const kinds: readonly string[] = CASE_KINDS
  const areas = m.areaKinds ?? []
  const caseKinds = areas.flatMap((a) =>
    a.caseKinds
      .filter((k) => !kinds.includes(k))
      .map((k) => `areaKind ${a.key}: caseKinds names ${k}, which is not a case kind`),
  )
  const fallback = m.defaultArea
  if (fallback === undefined) {
    return areas.length === 0
      ? caseKinds
      : [...caseKinds, 'areaKinds needs a defaultArea for a parcel no area names']
  }
  return areas.some((a) => a.key === fallback)
    ? caseKinds
    : [...caseKinds, `defaultArea ${fallback} is not an area kind`]
}

function slotIssues(m: Manifest): string[] {
  const boards = new Set(m.boardTypes.map((b) => b.key))
  const lifecycles = new Set((m.lifecycles ?? []).map((l) => l.key))
  const authority = (m.authoritySlots ?? []).flatMap((s) => [
    ...s.boardTypes
      .filter((b) => !boards.has(b))
      .map((b) => `authoritySlot ${s.key}: boardTypes names ${b}, which is not a board type`),
    ...(s.boundBy === 'town' && s.actorFor !== undefined
      ? [`authoritySlot ${s.key}: boundBy town needs no actorFor`]
      : []),
    ...(s.boundBy === 'party_election' && s.actorFor === undefined
      ? [`authoritySlot ${s.key}: boundBy party_election needs actorFor`]
      : []),
  ])
  const prerequisites = new Set(
    (m.linkKinds ?? []).filter((k) => shapeOf(k) === 'prerequisite').map((k) => k.key),
  )
  const ordering = (m.orderingSlots ?? []).flatMap((s) => [
    ...s.reviewKinds
      .filter((r) => !lifecycles.has(r.lifecycle))
      .map(
        (r) =>
          `orderingSlot ${s.key}: reviewKind ${r.key} names lifecycle ${r.lifecycle}, which is not declared`,
      ),
    ...(prerequisites.has(s.linkKind)
      ? []
      : [`orderingSlot ${s.key}: linkKind ${s.linkKind} is not a prerequisite link kind`]),
  ])
  return [...authority, ...ordering]
}

function modeIssues(v: VestingKindData): string[] {
  const modes: readonly string[] = VESTING_MODES
  return Object.entries(v.modes ?? {}).flatMap(([setting, spec]) => {
    const at = `vestingKind ${v.key}:`
    if (!isSettingKind(setting))
      return [`${at} modes names ${setting}, which is not a setting kind`]
    if (!modes.includes(spec.mode)) {
      return [`${at} mode for ${setting} is not one of ${VESTING_MODES.join(', ')}`]
    }
    const parsed = VestingModeSchema.safeParse(spec)
    if (!parsed.success) return [`${at} mode ${spec.mode} for ${setting} is missing its fields`]
    const only = MODES_ONLY_FOR[parsed.data.mode]
    return only === undefined || (only as readonly string[]).includes(setting)
      ? []
      : [`${at} mode ${spec.mode} is not allowed for ${setting}`]
  })
}

function vestingIssues(m: Manifest): string[] {
  const events = declaredEvents(m)
  const vests = new Set((m.linkKinds ?? []).filter((k) => shapeOf(k) === 'vests').map((k) => k.key))
  const kinds = (m.vestingKinds ?? []).flatMap((v) => {
    const at = `vestingKind ${v.key}:`
    const settings = (list: readonly string[], field: string) =>
      list.flatMap((k) => {
        if (!isSettingKind(k)) return [`${at} ${field} names ${k}, which is not a setting kind`]
        return k === CAPTURED_BY_VALUE
          ? [`${at} ${field} names ${k}, which is captured at submission and cannot vest`]
          : []
      })
    return [
      ...settings(v.settings, 'settings'),
      ...settings(v.optInLater ?? [], 'optInLater'),
      ...v.fixedBy
        .filter((f) => !events.has(f.event))
        .map((f) => `${at} fixedBy event ${f.event} is not declared`),
      ...(v.endedBy ?? [])
        .filter((e) => !events.has(e))
        .map((e) => `${at} endedBy event ${e} is not declared`),
      ...(v.runsWithLand === true && v.passesBy === undefined
        ? [
            `${at} runsWithLand needs passesBy, the vests link a later case on the parcel receives it by`,
          ]
        : []),
      ...modeIssues(v),
      ...(v.passesBy !== undefined && !vests.has(v.passesBy)
        ? [`${at} passesBy ${v.passesBy} is not a vests link kind`]
        : []),
    ]
  })
  const never = (m.neverVest ?? [])
    .filter((k) => !isSettingKind(k))
    .map((k) => `neverVest names ${k}, which is not a setting kind`)
  return [...kinds, ...never]
}

export function phaseFourIssues(m: Manifest): string[] {
  return [
    ...clockGroupIssues(m),
    ...holdKindIssues(m),
    ...linkKindIssues(m),
    ...lifecycleClockRuleIssues(m),
    ...electionActorIssues(m),
    ...areaIssues(m),
    ...slotIssues(m),
    ...vestingIssues(m),
    ...gateConditionIssues(m),
    ...projectCaseIssues(m),
  ]
}
