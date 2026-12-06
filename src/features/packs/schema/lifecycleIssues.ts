import { eventKeyIssues } from './eventKeyIssues'
import { lifecycleActionIssues } from './lifecycleActionIssues'
import { lifecycleAdditionIssues } from './lifecycleAdditionIssues'
import { lifecycleGraphIssues } from './lifecycleGraphIssues'
import { lifecycleReferenceIssues } from './lifecycleReferenceIssues'
import type { PackManifestData } from './manifest'

export function lifecycleIssues(m: PackManifestData): string[] {
  return [
    ...lifecycleGraphIssues(m.lifecycles ?? []),
    ...lifecycleReferenceIssues(m),
    ...lifecycleActionIssues(m),
    ...eventKeyIssues(m),
    ...lifecycleAdditionIssues(m),
  ]
}
