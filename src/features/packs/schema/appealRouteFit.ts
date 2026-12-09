import type { AppealRouteData } from './appealRoutes'
import type { PackManifestData } from './manifest'

type Lifecycles = NonNullable<PackManifestData['lifecycles']>
type Lifecycle = Lifecycles[number]

export function filingActorIssues(
  r: AppealRouteData,
  appeal: Lifecycle | null,
  m: PackManifestData,
): string[] {
  const opener = appeal?.transitions.find((t) => t.key === r.openWith)
  if (opener === undefined) return []
  const roles = new Set((m.lifecycleRoles ?? []).map((role) => role.key))
  if (opener.actors.some((a) => a === 'official' || roles.has(a))) return []
  return [
    `appealRoute ${r.key}: openWith ${r.openWith} lists only ${opener.actors.join(', ')}, so staff cannot file it as official or a lifecycle role`,
  ]
}

function appealedKinds(r: AppealRouteData, lifecycles: Lifecycles): Set<string> {
  if ('node' in r.from) return new Set(['application'])
  if (!('transitions' in r.from)) return new Set()
  const keys = new Set(r.from.transitions)
  const named = r.parentLifecycles
  return new Set(
    lifecycles
      .filter((l) => named === undefined || named.includes(l.key))
      .filter((l) => l.transitions.some((t) => keys.has(t.key)))
      .map((l) => l.caseKind),
  )
}

export function linkTargetIssues(
  r: AppealRouteData,
  lifecycles: Lifecycles,
  m: PackManifestData,
): string[] {
  const link = (m.linkKinds ?? []).find((k) => k.key === r.linkKind)
  if (link === undefined) return []
  const mismatched = [...appealedKinds(r, lifecycles)].filter((kind) => kind !== link.to)
  if (mismatched.length === 0) return []
  return [
    `appealRoute ${r.key}: linkKind ${r.linkKind} links to ${link.to}, but the appealed case is ${mismatched.join(' or ')}`,
  ]
}
