import { lifecycleGraphIssues } from './lifecycleGraphIssues'
import type { PackManifestData } from './manifest'

export function lifecycleIssues(m: PackManifestData): string[] {
  return [...lifecycleGraphIssues(m.lifecycles ?? [])]
}
