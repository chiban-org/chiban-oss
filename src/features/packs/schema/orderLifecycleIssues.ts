import type { PackManifestData } from './manifest'

export function orderLifecycleIssues(m: Pick<PackManifestData, 'rules' | 'lifecycles'>): string[] {
  const declared = new Set(
    (m.lifecycles ?? []).filter((l) => l.caseKind === 'enforcement_order').map((l) => l.key),
  )
  return m.rules.flatMap((r) =>
    r.kind !== 'cease_and_desist' || declared.has(r.lifecycle)
      ? []
      : [
          `cease_and_desist rule ${r.key} names ${r.lifecycle}, which is not a declared enforcement order lifecycle`,
        ],
  )
}
