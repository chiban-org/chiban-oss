import type { SuitePack } from './suitePacks'

const WORLD_TYPE_KEYS = ['BP', 'VAR']

function typeKeyIssues(suite: SuitePack): string[] {
  const { scenarios } = suite
  const known = new Set([...scenarios.types.map((t) => t.key), ...WORLD_TYPE_KEYS])
  const used: (readonly [string, string])[] = [
    ['intake', scenarios.intake.typeKey],
    ['permit', scenarios.permit.typeKey],
    ...scenarios.notices.map((c, i) => [`notices[${i}]`, c.typeKey] as const),
    ...scenarios.decisions.map((c, i) => [`decisions[${i}].board`, c.board.typeKey] as const),
    ...scenarios.runOut.map((c, i) => [`runOut[${i}]`, c.typeKey] as const),
  ]
  return used
    .filter(([, key]) => !known.has(key))
    .map(([path, key]) => `${path}.typeKey ${key} is not a fixture type`)
}

function classificationIssues(suite: SuitePack): string[] {
  const { scenarios, pack } = suite
  const known = new Set(pack.classificationKeys)
  const bodyClassifications = scenarios.types.flatMap((t) =>
    'body' in t.source && t.source.body.classification !== undefined
      ? [[`types ${t.key}`, t.source.body.classification] as const]
      : [],
  )
  const named: (readonly [string, string])[] = [
    ['world.buildingType', scenarios.world.buildingType.classification],
    ['world.boardClassificationKey', scenarios.world.boardClassificationKey],
    ...bodyClassifications,
  ]
  return named
    .filter(([, key]) => !known.has(key))
    .map(([path, key]) => `${path} classification ${key} is not in the pack`)
}

function starterIssues(suite: SuitePack): string[] {
  const known = new Set(suite.pack.starters.map((s) => s.id))
  return suite.scenarios.types.flatMap((t) =>
    'starterId' in t.source && !known.has(t.source.starterId)
      ? [`types ${t.key} starter ${t.source.starterId} is not in the pack`]
      : [],
  )
}

function ruleIssues(suite: SuitePack): string[] {
  const { scenarios, pack } = suite
  const rules = pack.manifest.rules
  const keys = new Set(rules.map((r) => r.key))
  const cureKeys = new Set(rules.filter((r) => r.kind === 'cure_notice').map((r) => r.key))
  const windows = [
    ...scenarios.windowsShownBy.decisions.map((key) => ['decisions', key] as const),
    ...scenarios.windowsShownBy.permit.map((key) => ['permit', key] as const),
  ]
  const cures = scenarios.enforcement.flatMap((c) =>
    c.procedure.kind === 'cure' ? [[c.label, c.procedure.ruleKey] as const] : [],
  )
  return [
    ...windows
      .filter(([, key]) => !keys.has(key))
      .map(([where, key]) => `windowsShownBy.${where} rule ${key} is not in the pack`),
    ...cures
      .filter(([, key]) => !cureKeys.has(key))
      .map(([label, key]) => `enforcement ${label} cure rule ${key} is not a cure notice rule`),
  ]
}

function localOptionIssues(suite: SuitePack): string[] {
  const known = new Set(suite.pack.manifest.localOptions.options.map((o) => o.key))
  return suite.scenarios.runOut.flatMap((c) =>
    Object.keys(c.localOptions ?? {})
      .filter((key) => !known.has(key))
      .map((key) => `runOut ${c.label} local option ${key} is not in the pack`),
  )
}

export function scenarioIssues(suite: SuitePack): string[] {
  return [
    ...classificationIssues(suite),
    ...localOptionIssues(suite),
    ...starterIssues(suite),
    ...ruleIssues(suite),
    ...typeKeyIssues(suite),
  ]
}
