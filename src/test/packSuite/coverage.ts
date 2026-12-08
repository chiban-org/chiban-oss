import { AppError, ErrorIds } from '@/constants/errorIds'
import { orderRuleKeyForKind } from '@/features/enforcement/orderAvailability'
import { ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import type { SuitePack } from './suitePacks'

export type CoverageRoute = 'run_out' | 'decisions' | 'permit' | 'enforcement' | 'records'

const ENFORCEMENT_EVENTS: readonly string[] = [
  ...ENGINE_EVENTS.enforcement_case,
  ...ENGINE_EVENTS.enforcement_order,
  ...ENGINE_EVENTS.citation,
]
const RECORDS_EVENTS: readonly string[] = ENGINE_EVENTS.records_request

function latestByKey(rules: readonly PackRule[]): Map<string, PackRule> {
  const latest = new Map<string, PackRule>()
  for (const rule of rules) {
    const held = latest.get(rule.key)
    if (held === undefined || rule.version > held.version) latest.set(rule.key, rule)
  }
  return latest
}

function clockRules(suite: SuitePack): ClockRule[] {
  return [...latestByKey(suite.pack.manifest.rules).values()].filter(
    (r): r is ClockRule => r.kind === 'clock',
  )
}

function ruleOfKind<K extends PackRule['kind']>(
  suite: SuitePack,
  key: string | null,
  kind: K,
): Extract<PackRule, { kind: K }> | null {
  const rule = key === null ? undefined : latestByKey(suite.pack.manifest.rules).get(key)
  return rule?.kind === kind ? (rule as Extract<PackRule, { kind: K }>) : null
}

export function routeOf(suite: SuitePack, ruleKey: string): CoverageRoute {
  const rule = clockRules(suite).find((r) => r.key === ruleKey)
  if (rule === undefined)
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'No clock rule in the suite pack', {
      ruleKey,
      packId: suite.id,
    })
  if (ENFORCEMENT_EVENTS.includes(rule.startEvent)) return 'enforcement'
  if (RECORDS_EVENTS.includes(rule.startEvent)) return 'records'
  if (suite.scenarios.windowsShownBy.decisions.includes(ruleKey)) return 'decisions'
  if (suite.scenarios.windowsShownBy.permit.includes(ruleKey)) return 'permit'
  return 'run_out'
}

export function rulesNeedingCoverage(suite: SuitePack): string[] {
  return clockRules(suite)
    .filter((r) => r.consequence.kind !== 'none_stated')
    .map((r) => r.key)
}

function boundRuleKeys(suite: SuitePack, typeKey: string): Set<string> {
  const { scenarios, pack } = suite
  const source = scenarios.types.find((t) => t.key === typeKey)?.source
  const typeBody =
    source === undefined
      ? undefined
      : 'starterId' in source
        ? pack.starters.find((s) => s.id === source.starterId)?.applicationType
        : source.body
  const classification =
    typeBody?.classification ??
    (typeKey === 'VAR'
      ? scenarios.world.boardClassificationKey
      : scenarios.world.buildingType.classification)
  const bindings =
    typeBody?.bindings ?? (typeKey === 'BP' ? scenarios.world.buildingType.bindings : [])
  const mandatory =
    pack.manifest.classifications.find((c) => c.key === classification)?.mandatoryRuleKeys ?? []
  return new Set([...bindings, ...mandatory])
}

export function runOutRuleKeys(suite: SuitePack): string[] {
  const keys = suite.scenarios.runOut.flatMap((c) => {
    const bound = boundRuleKeys(suite, c.typeKey)
    return clockRules(suite)
      .filter((r) => r.startEvent === c.event && bound.has(r.key))
      .map((r) => r.key)
  })
  return [...new Set(keys)].sort()
}

function citationRulesReached(suite: SuitePack, branch: 'default' | 'hearing_upheld'): string[] {
  const rule = [...latestByKey(suite.pack.manifest.rules).values()].find(
    (r) => r.kind === 'citation',
  )
  if (rule?.kind !== 'citation') return []
  return branch === 'default'
    ? [rule.responseRuleKey]
    : [rule.responseRuleKey, rule.hearingNoticeRuleKey, rule.appealRuleKey]
}

export function enforcementRulesReached(suite: SuitePack): string[] {
  const keys = suite.scenarios.enforcement.flatMap((c) => {
    if (c.procedure.kind === 'cure') {
      const cure = ruleOfKind(suite, c.procedure.ruleKey, 'cure_notice')
      return cure === null ? [] : [cure.cureRuleKey]
    }
    if (c.procedure.kind === 'citation') return citationRulesReached(suite, c.procedure.branch)
    if (c.provisionKind !== 'zoning_ordinance' && c.provisionKind !== 'building_code') return []
    const order = ruleOfKind(suite, orderRuleKeyForKind(c.provisionKind), 'cease_and_desist')
    if (order === null) return []
    return c.procedure.judgment
      ? [order.answerRuleKey, order.judgmentAppealRuleKey]
      : [order.answerRuleKey]
  })
  return [...new Set(keys)].sort()
}

export function uncoveredRules(suite: SuitePack): string[] {
  const runOut = new Set(runOutRuleKeys(suite))
  const enforcement = new Set(enforcementRulesReached(suite))
  const uncovered = rulesNeedingCoverage(suite).filter((key) => {
    const route = routeOf(suite, key)
    if (route === 'run_out') return !runOut.has(key)
    if (route === 'enforcement') return !enforcement.has(key)
    return false
  })
  return [...new Set(uncovered)].sort()
}

export function windowShown(text: string, pack: StatePack, ruleKey: string): boolean {
  const rule = [...latestByKey(pack.manifest.rules).values()].find((r) => r.key === ruleKey)
  if (rule?.kind !== 'clock') return false
  let inGraph = false
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) inGraph = line === '## Appeal graph'
    else if (inGraph && line.includes(rule.label) && line.includes(rule.consequence.text)) {
      return true
    }
  }
  return false
}
