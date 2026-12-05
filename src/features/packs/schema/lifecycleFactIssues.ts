import { localOptionFactIssues } from '../localOptionChecks'
import { flattenConditions, type OnlyWhen } from './factConditions'
import type { PackManifestData } from './manifest'

export function declaredFactIssues(
  where: string,
  onlyWhen: OnlyWhen | undefined,
  m: PackManifestData,
): string[] {
  const determinations = new Set(m.determinations.map((d) => d.key))
  const options = new Map(m.localOptions.options.map((o) => [o.key, o]))
  return flattenConditions(onlyWhen).flatMap((c) => {
    if (c.fact === 'determination' && !determinations.has(c.key)) {
      return [`${where} condition names determination ${c.key}, which the pack does not declare`]
    }
    return c.fact === 'localOption' ? localOptionFactIssues(where, c, options) : []
  })
}
