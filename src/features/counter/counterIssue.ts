import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { TownFactValues } from '@/features/lifecycle/choose/lifecycleFor'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { directIssueSwitchOf, switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'

export function issuesAtCounter(body: ApplicationTypeBody, facts: TownFactValues): boolean {
  const pack = loadPack()
  const lifecycle =
    body.classification === undefined
      ? null
      : lifecycleForClassification(pack, body.classification, facts)
  const key = lifecycle === null ? null : directIssueSwitchOf(lifecycle)
  if (key === null) return body.workflow.allowsDirectIssue
  return (body.workflow.switches?.[key] ?? switchDefaultsOf(pack)[key]) === true
}
