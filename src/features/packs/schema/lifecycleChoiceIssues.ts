import type { PackManifestData } from './manifest'

function lifecycleRequiredIssues(m: PackManifestData): string[] {
  const enforcement = new Set(m.roles.classifications.enforcement)
  return m.classifications
    .filter((c) => !enforcement.has(c.key))
    .filter((c) => c.lifecycleKey === undefined && c.lifecycleBy === undefined)
    .map((c) => `classification ${c.key}: an application classification must name a lifecycle`)
}

export function lifecycleChoiceIssues(m: PackManifestData): string[] {
  return [...lifecycleRequiredIssues(m), ...lifecycleByIssues(m)]
}

function lifecycleByIssues(m: PackManifestData): string[] {
  const declared = new Set((m.lifecycles ?? []).map((l) => l.key))
  return m.classifications.flatMap((c) => {
    const by = c.lifecycleBy
    if (by === undefined) return []
    const at = `classification ${c.key}:`
    if (c.lifecycleKey !== undefined) return [`${at} names both lifecycleKey and lifecycleBy`]
    const choices = m.localOptions.townFacts.find((f) => f.key === by.townFact)?.choices
    if (choices === undefined) {
      return [`${at} lifecycleBy names town fact ${by.townFact}, which is not categorical`]
    }
    return [
      ...choices.flatMap((choice) => {
        const named = by.lifecycles[choice.key]
        if (named === undefined) return [`${at} lifecycleBy does not cover choice ${choice.key}`]
        return declared.has(named)
          ? []
          : [
              `${at} lifecycleBy choice ${choice.key} names lifecycle ${named}, which is not declared`,
            ]
      }),
      ...(declared.has(by.default)
        ? []
        : [`${at} lifecycleBy default names lifecycle ${by.default}, which is not declared`]),
    ]
  })
}
