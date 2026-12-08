import { civilActionFilingIssues } from './civilActionFilingIssues'
import { eventKeyIssues } from './eventKeyIssues'
import { lifecycleActionIssues } from './lifecycleActionIssues'
import { lifecycleAdditionIssues } from './lifecycleAdditionIssues'
import { lifecycleChoiceIssues } from './lifecycleChoiceIssues'
import { lifecycleGraphIssues } from './lifecycleGraphIssues'
import { lifecycleParentIssues, reopeningFiredByLinks } from './lifecycleParentIssues'
import { purposeIssues } from './lifecyclePurposeIssues'
import { lifecycleReferenceIssues } from './lifecycleReferenceIssues'
import { lifecycleVersionKeyIssues } from './lifecycleVersionKeyIssues'
import type { PackManifestData } from './manifest'

export function lifecycleIssues(m: PackManifestData): string[] {
  return [
    ...lifecycleGraphIssues(m.lifecycles ?? [], reopeningFiredByLinks(m)),
    ...lifecycleReferenceIssues(m),
    ...lifecycleActionIssues(m),
    ...eventKeyIssues(m),
    ...lifecycleAdditionIssues(m),
    ...lifecycleParentIssues(m),
    ...purposeIssues(m),
    ...civilActionFilingIssues(m),
    ...lifecycleChoiceIssues(m),
    ...lifecycleVersionKeyIssues(m.lifecycles ?? [], m),
  ]
}
